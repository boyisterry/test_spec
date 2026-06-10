"""Verify (and optionally bootstrap) the Python toolchain needed by generated UI tests.

Strategy:
  1. Locate (or create) a project-level virtualenv. Default candidates, in order:
        $UI_SKILL_VENV  ->  ./.venv  ->  ./venv  ->  ./.uicase-venv (created here)
     The first that exists OR can be created is used. Once chosen, all package
     installs target THAT interpreter, never the system Python.
  2. Inside the venv, check pytest / playwright / pytest-playwright / allure-pytest.
     `--auto-install` will `pip install` the missing ones (with optional --pip-index-url).
  3. Install chromium browser binary (`playwright install chromium`). If it fails
     (e.g. corporate proxy blocks the CDN), retry once with PLAYWRIGHT_DOWNLOAD_HOST
     set from --browser-mirror or $PLAYWRIGHT_DOWNLOAD_HOST. Browser failure is
     reported as a soft warning so code generation can still proceed.

Usage:
    python env_check.py
    python env_check.py --auto-install
    python env_check.py --auto-install --pip-index-url https://mirrors.aliyun.com/pypi/simple/
    python env_check.py --auto-install --browser-mirror https://npmmirror.com/mirrors/playwright
    python env_check.py --json
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import subprocess
import sys
import venv
from pathlib import Path

REQUIRED_PACKAGES = {
    "pytest": "pytest",
    "playwright": "playwright",
    "pytest_playwright": "pytest-playwright",
    "allure_pytest": "allure-pytest",
}
MIN_PY = (3, 9)
DEFAULT_VENV_DIR = ".uicase-venv"
VENV_CANDIDATES = (".venv", "venv", DEFAULT_VENV_DIR)

# Required environment variables for Preflight (--require-env).
# At least one of UI_BASE_URL_PC / UI_BASE_URL_H5 must be set.
PREFLIGHT_URL_VARS = ("UI_BASE_URL_PC", "UI_BASE_URL_H5")


# --------------------------------------------------------------------------- venv

def venv_python(venv_dir: Path) -> Path:
    if platform.system() == "Windows":
        return venv_dir / "Scripts" / "python.exe"
    return venv_dir / "bin" / "python"


def is_valid_venv(venv_dir: Path) -> bool:
    return venv_dir.is_dir() and venv_python(venv_dir).exists()


def find_or_create_venv(project_root: Path, override: str | None, auto_create: bool) -> tuple[Path, bool]:
    """Return (venv_dir, created_now)."""
    if override:
        chosen = Path(override)
        if not chosen.is_absolute():
            chosen = (project_root / chosen).resolve()
        if is_valid_venv(chosen):
            return chosen, False
        if auto_create:
            print(f"[env_check] creating venv at {chosen}", flush=True)
            venv.create(chosen, with_pip=True)
            return chosen, True
        return chosen, False

    for name in VENV_CANDIDATES:
        candidate = project_root / name
        if is_valid_venv(candidate):
            return candidate, False

    target = project_root / DEFAULT_VENV_DIR
    if auto_create:
        print(f"[env_check] no venv found; creating {target}", flush=True)
        venv.create(target, with_pip=True)
        return target, True
    return target, False


# --------------------------------------------------------------------------- checks

def venv_python_version(py: Path) -> tuple[bool, str]:
    if not py.exists():
        return False, ""
    try:
        out = subprocess.check_output(
            [str(py), "-c", "import sys;print('%d.%d.%d' % sys.version_info[:3])"],
            text=True,
        ).strip()
    except Exception as e:
        return False, str(e)
    parts = tuple(int(x) for x in out.split(".")[:2])
    return parts >= MIN_PY, out


def check_packages(py: Path) -> dict[str, bool]:
    if not py.exists():
        return {m: False for m in REQUIRED_PACKAGES}
    snippet = (
        "import importlib,json,sys\n"
        "mods=" + json.dumps(list(REQUIRED_PACKAGES.keys())) + "\n"
        "out={}\n"
        "for m in mods:\n"
        "    try:\n"
        "        importlib.import_module(m); out[m]=True\n"
        "    except Exception:\n"
        "        out[m]=False\n"
        "print(json.dumps(out))\n"
    )
    try:
        raw = subprocess.check_output([str(py), "-c", snippet], text=True).strip()
        return json.loads(raw)
    except Exception:
        return {m: False for m in REQUIRED_PACKAGES}


def playwright_browser_dir(py: Path) -> Path:
    env_dir = os.environ.get("PLAYWRIGHT_BROWSERS_PATH")
    if env_dir:
        return Path(env_dir)
    home = Path.home()
    if platform.system() == "Windows":
        return home / "AppData" / "Local" / "ms-playwright"
    if platform.system() == "Darwin":
        return home / "Library" / "Caches" / "ms-playwright"
    return home / ".cache" / "ms-playwright"


def check_browser(py: Path) -> bool:
    cache = playwright_browser_dir(py)
    if cache.exists() and any(p.name.startswith("chromium-") for p in cache.iterdir()):
        return True
    return False


SYSTEM_CHROME_PATHS = (
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
)


def detect_system_chrome() -> str | None:
    for p in SYSTEM_CHROME_PATHS:
        if Path(p).exists():
            return p
    return None


# --------------------------------------------------------------------------- install

def pip_install(py: Path, packages: list[str], index_url: str | None) -> bool:
    cmd = [str(py), "-m", "pip", "install", "--upgrade", *packages]
    if index_url:
        cmd.extend(["--index-url", index_url])
    print(f"[env_check] $ {' '.join(cmd)}", flush=True)
    return subprocess.call(cmd) == 0


def playwright_install(py: Path, mirror: str | None) -> tuple[bool, str]:
    """Try to install chromium. Returns (ok, log_tail)."""
    env = os.environ.copy()
    if mirror:
        env["PLAYWRIGHT_DOWNLOAD_HOST"] = mirror
    cmd = [str(py), "-m", "playwright", "install", "chromium"]
    label = f"PLAYWRIGHT_DOWNLOAD_HOST={mirror} " if mirror else ""
    print(f"[env_check] $ {label}{' '.join(cmd)}", flush=True)
    try:
        proc = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=600)
    except subprocess.TimeoutExpired as e:
        return False, f"timeout: {e}"
    tail = "\n".join((proc.stdout + proc.stderr).splitlines()[-15:])
    return proc.returncode == 0, tail


# --------------------------------------------------------------------------- driver

def run(
    project_root: Path,
    venv_override: str | None,
    auto_install: bool,
    pip_index_url: str | None,
    browser_mirror: str | None,
) -> dict:
    venv_dir, created = find_or_create_venv(project_root, venv_override, auto_install)
    py = venv_python(venv_dir)

    py_ok, py_ver = venv_python_version(py) if py.exists() else (False, "")
    pkg_status = check_packages(py) if py_ok else {m: False for m in REQUIRED_PACKAGES}
    missing_modules = [m for m, ok in pkg_status.items() if not ok]
    browser_ok = check_browser(py) if py_ok else False
    browser_log = ""

    if auto_install and py_ok and missing_modules:
        pip_pkgs = [REQUIRED_PACKAGES[m] for m in missing_modules]
        if pip_install(py, pip_pkgs, pip_index_url):
            pkg_status = check_packages(py)
            missing_modules = [m for m, ok in pkg_status.items() if not ok]

    if auto_install and py_ok and not missing_modules and not browser_ok:
        ok, browser_log = playwright_install(py, None)
        if not ok and browser_mirror:
            print("[env_check] retrying chromium install via mirror", flush=True)
            ok, browser_log = playwright_install(py, browser_mirror)
        elif not ok and os.environ.get("PLAYWRIGHT_DOWNLOAD_HOST"):
            ok, browser_log = playwright_install(py, os.environ["PLAYWRIGHT_DOWNLOAD_HOST"])
        browser_ok = ok or check_browser(py)

    package_ok = py_ok and not missing_modules
    system_chrome = detect_system_chrome()
    runnable = browser_ok or bool(system_chrome)
    overall = package_ok and runnable

    return {
        "ok": overall,
        "package_ok": package_ok,
        "browser_ok": browser_ok,
        "system_chrome": system_chrome,
        "runnable": runnable,
        "channel_hint": "chrome" if (system_chrome and not browser_ok) else None,
        "venv_dir": str(venv_dir),
        "venv_python": str(py),
        "venv_created_now": created,
        "python_version": py_ver,
        "python_ok": py_ok,
        "packages": pkg_status,
        "missing": missing_modules,
        "browser_dir": str(playwright_browser_dir(py)),
        "browser_log_tail": browser_log,
        "install_hint": (
            f"{py} -m pip install " + " ".join(REQUIRED_PACKAGES[m] for m in missing_modules)
            if missing_modules
            else ""
        ),
        "browser_hint": (
            f"{py} -m playwright install chromium\n"
            "# If your network blocks the default CDN, retry with a mirror:\n"
            f"PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright {py} -m playwright install chromium\n"
            "# Or install behind a corporate proxy:\n"
            f"HTTPS_PROXY=http://your-proxy:port {py} -m playwright install chromium\n"
            "# Or skip the Playwright Chromium download entirely and use system Chrome:\n"
            "pytest --browser-channel chrome   # see conftest.py"
        ),
    }


def check_preflight_env() -> dict:
    """Verify Preflight required env vars (Stage 0 of v2 workflow)."""
    have_url = [v for v in PREFLIGHT_URL_VARS if os.environ.get(v)]
    missing_url = bool(not have_url)
    missing: list[str] = []
    if missing_url:
        missing.append("UI_BASE_URL_PC or UI_BASE_URL_H5 (at least one)")
    return {
        "ok": not missing,
        "have_url": have_url,
        "missing": missing,
        "values": {
            v: ("set" if os.environ.get(v) else "")
            for v in PREFLIGHT_URL_VARS
        },
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project-root", type=Path, default=Path.cwd(),
                    help="Project root that owns the venv (default: cwd)")
    ap.add_argument("--venv", help="Explicit venv directory (relative to project root or absolute)")
    ap.add_argument("--auto-install", action="store_true",
                    help="Create venv if missing, then pip install + playwright install")
    ap.add_argument("--pip-index-url", help="Override pip index, e.g. mirrors.aliyun.com")
    ap.add_argument("--browser-mirror",
                    help="PLAYWRIGHT_DOWNLOAD_HOST fallback when default CDN is blocked")
    ap.add_argument("--require-env", action="store_true",
                    help="Verify Preflight env vars (UI_BASE_URL_PC/H5)")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    if args.require_env:
        pre = check_preflight_env()
        if args.json:
            print(json.dumps(pre, indent=2, ensure_ascii=False))
        else:
            for k, v in pre["values"].items():
                print(f"  - {k:<18s} {'OK' if v else 'MISSING'}")
            if not pre["ok"]:
                print()
                print("Preflight failed. Ask the user to provide and export:")
                for m in pre["missing"]:
                    print(f"  ! export {m}=...")
                print()
                print("Tip: set the target URL in the shell before running exploration:")
                print("  ! export UI_BASE_URL_PC='https://staging.pc.example.com'")
                print("  ! export UI_BASE_URL_H5='https://staging.h5.example.com'")
        return 0 if pre["ok"] else 1

    result = run(
        project_root=args.project_root.resolve(),
        venv_override=args.venv,
        auto_install=args.auto_install,
        pip_index_url=args.pip_index_url,
        browser_mirror=args.browser_mirror,
    )

    if args.json:
        print(json.dumps(result, indent=2, ensure_ascii=False))
    else:
        print(f"venv     : {result['venv_dir']}  (created_now={result['venv_created_now']})")
        print(f"python   : {result['python_version'] or 'N/A'}  ({'OK' if result['python_ok'] else 'FAIL, need >= 3.9'})")
        print(f"interpreter: {result['venv_python']}")
        for mod, ok in result["packages"].items():
            print(f"  - {mod:<20s} {'OK' if ok else 'MISSING'}")
        print(f"browsers : {'OK' if result['browser_ok'] else 'MISSING'} (cache: {result['browser_dir']})")
        if result["system_chrome"]:
            print(f"system Chrome : {result['system_chrome']}")
            if not result["browser_ok"]:
                print("                ↑ Playwright Chromium not installed; will run with channel='chrome'")
        if result["browser_log_tail"]:
            print("--- last browser-install output ---")
            print(result["browser_log_tail"])
            print("-----------------------------------")
        if not result["ok"]:
            print()
            print("Run the following to fix:")
            if result["missing"]:
                print(f"  {result['install_hint']}")
            if not result["browser_ok"] and not result["system_chrome"]:
                print(result["browser_hint"])
    # Soft-success: if packages installed but only the browser is missing, exit 0
    # so that code generation can still proceed. The skill prompts the user.
    return 0 if result["package_ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
