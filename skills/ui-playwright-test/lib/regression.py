"""Run pytest against the generated ui_cases/<一级模块>/ directory once.

In v2 the explorer stage already proved every recorded step works against the
real DOM; regression is a one-shot verification pass. **No auto-retry, no LLM
repair** — if pytest fails, the caller surfaces the failure to the user.

Usage:
    python regression.py --dir ui_cases/<一级模块> [--marker p0] [--device "iPhone 13"] \
        [--browser-channel chrome] [--target cases/test_<module>.py ...]

Outputs JSON to stdout:
    { ok, returncode, failed_count, failed:[{name,status,message,trace}],
      traces, screenshots, stdout_tail, stderr_tail }
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path


def resolve_python(python_override: str | None) -> str:
    if python_override:
        return python_override
    cwd = Path.cwd()
    for name in (".venv", "venv", ".uicase-venv"):
        cand = cwd / name / ("Scripts" if os.name == "nt" else "bin") / ("python.exe" if os.name == "nt" else "python")
        if cand.exists():
            return str(cand)
    return sys.executable


def run_pytest(
    case_dir: Path,
    targets: list[str],
    marker: str | None,
    device: str | None,
    base_url: str | None,
    browser_channel: str | None,
    python_bin: str,
) -> dict:
    cmd: list[str] = [
        python_bin,
        "-m",
        "pytest",
        "-q",
        "--alluredir=allure-results",
        "--tracing=retain-on-failure",
        "--screenshot=only-on-failure",
        "--video=retain-on-failure",
    ]
    cmd.extend(targets)
    if marker:
        cmd.extend(["-m", marker])
    if device:
        cmd.extend(["--device", device])
    if base_url:
        cmd.extend(["--base-url", base_url])
    if browser_channel:
        cmd.extend(["--browser-channel", browser_channel])

    print(f"[regression] cwd={case_dir}", flush=True)
    print(f"[regression] $ {' '.join(cmd)}", flush=True)

    proc = subprocess.run(cmd, cwd=case_dir, capture_output=True, text=True)
    return {
        "returncode": proc.returncode,
        "stdout": proc.stdout,
        "stderr": proc.stderr,
        "cmd": cmd,
    }


def collect_artifacts(case_dir: Path) -> dict:
    allure_dir = case_dir / "allure-results"
    failed: list[dict] = []
    if allure_dir.exists():
        for f in allure_dir.glob("*-result.json"):
            try:
                data = json.loads(f.read_text(encoding="utf-8"))
            except Exception:
                continue
            if data.get("status") in {"failed", "broken"}:
                failed.append(
                    {
                        "name": data.get("fullName") or data.get("name"),
                        "status": data.get("status"),
                        "message": (data.get("statusDetails") or {}).get("message", ""),
                        "trace": (data.get("statusDetails") or {}).get("trace", ""),
                    }
                )
    traces = sorted(
        str(p.relative_to(case_dir))
        for p in case_dir.glob("test-results/**/trace.zip")
    )
    screenshots = sorted(
        str(p.relative_to(case_dir))
        for p in case_dir.glob("test-results/**/*.png")
    )
    return {"failed": failed, "traces": traces, "screenshots": screenshots}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", type=Path, required=True, help="ui_cases/<一级模块> directory")
    ap.add_argument("--target", action="append", default=[],
                    help="Pytest target paths relative to --dir; repeatable. "
                         "Default: empty (collects everything under cases/).")
    ap.add_argument("--marker")
    ap.add_argument("--device")
    ap.add_argument("--base-url")
    ap.add_argument("--browser-channel",
                    help="Use a system browser channel instead of bundled Chromium "
                         "(e.g. 'chrome', 'msedge').")
    ap.add_argument("--python", help="Override interpreter (default: project venv -> sys.executable)")
    args = ap.parse_args()

    if not args.dir.exists():
        print(f"directory not found: {args.dir}", file=sys.stderr)
        return 2

    targets = args.target or []
    python_bin = resolve_python(args.python)
    result = run_pytest(
        args.dir, targets, args.marker, args.device, args.base_url, args.browser_channel, python_bin
    )
    artifacts = collect_artifacts(args.dir)

    summary = {
        "ok": result["returncode"] == 0,
        "returncode": result["returncode"],
        "targets": targets,
        "failed_count": len(artifacts["failed"]),
        "failed": artifacts["failed"],
        "traces": artifacts["traces"],
        "screenshots": artifacts["screenshots"],
        "stdout_tail": "\n".join(result["stdout"].splitlines()[-40:]),
        "stderr_tail": "\n".join(result["stderr"].splitlines()[-40:]),
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0 if summary["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
