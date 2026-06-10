"""Render Page Object + pytest case files from explorer artifacts (v2).

Inputs (produced by explorer.py during the Explore stage):
    <explore_dir>/plan.json        — case list with statuses
    <explore_dir>/selectors.json   — { case_id: [step_record, ...] } where each
                                     step_record contains action / strategy / args
                                     captured from a successful Playwright call.

Output layout under <out_root>:
    conftest.py
    pytest.ini
    pages/__init__.py
    pages/base_page.py
    pages/<module_slug>_page.py     — minimal POM (URL + open helper)
    cases/__init__.py
    cases/test_<module_slug>.py     — concrete locator calls inlined in @allure.step blocks
    fixtures/data.json
    README.md

Only cases with status == "passed" produce code. Blocked / skipped cases are
returned in the summary so the caller can write them to spec.md.

CLI:
    python codegen.py --explore ui_cases/<一级模块>/_explore --module <一级模块> --out ui_cases/<一级模块>
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
from dataclasses import dataclass, field
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
TPL_DIR = SKILL_DIR / "templates"
ASSETS_DIR = SKILL_DIR / "assets"


# ---------------------------------------------------------------------------
# naming

def slugify(text: str) -> str:
    text = (text or "").strip()
    if not text:
        return "page"
    slug = re.sub(r"[\s/\\]+", "_", text)
    slug = re.sub(r"[^\w一-鿿]+", "", slug)
    slug = slug.strip("_") or "page"
    return slug.lower()


def class_name(text: str) -> str:
    parts = re.split(r"[\s/_\-]+", (text or "").strip())
    return "".join(p.capitalize() for p in parts if p) or "Page"


def py_string(s: str) -> str:
    return (s or "").replace("\\", "\\\\").replace('"', '\\"')


def py_method_name(text: str, fallback: str = "case") -> str:
    safe = re.sub(r"[^\w]+", "_", text or "", flags=re.UNICODE)
    safe = safe.strip("_")
    if not safe:
        return fallback
    if safe[0].isdigit():
        safe = f"{fallback}_{safe}"
    return safe[:48]


# ---------------------------------------------------------------------------
# locator → code

def _q(value) -> str:
    """Render a Python literal for a value (str/int/float/bool/None)."""
    if value is None:
        return "None"
    if isinstance(value, bool):
        return "True" if value else "False"
    if isinstance(value, (int, float)):
        return repr(value)
    return f'"{py_string(str(value))}"'


def render_locator(args: dict) -> str:
    """Render a Playwright locator expression from an explorer step's args."""
    strategy = args.get("strategy") or "role"
    if strategy == "role":
        role = args.get("role", "")
        name = args.get("name")
        if name:
            return f'page.get_by_role({_q(role)}, name={_q(name)})'
        return f'page.get_by_role({_q(role)})'
    if strategy == "label":
        return f'page.get_by_label({_q(args.get("label", ""))})'
    if strategy == "placeholder":
        return f'page.get_by_placeholder({_q(args.get("placeholder", ""))})'
    if strategy == "text":
        exact = args.get("exact", False)
        if exact:
            return f'page.get_by_text({_q(args.get("text", ""))}, exact=True)'
        return f'page.get_by_text({_q(args.get("text", ""))})'
    if strategy == "test_id":
        return f'page.get_by_test_id({_q(args.get("test_id", ""))})'
    if strategy == "css":
        return f'page.locator({_q(args.get("css", ""))})'
    return f'page.locator({_q(args.get("css", ""))})  # unknown strategy: {strategy}'


def render_step_call(action: str, args: dict) -> list[str]:
    """Return Python lines (no leading indent) that execute one explorer step."""
    if action == "goto":
        return [f'page.goto({_q(args.get("url", ""))}, wait_until="domcontentloaded")']
    if action == "wait_timeout":
        return [f'page.wait_for_timeout({int(args.get("ms", 1000))})']

    locator = render_locator(args)
    timeout = args.get("timeout")
    timeout_kw = f", timeout={int(timeout)}" if timeout else ""

    if action == "click":
        return [f'{locator}.click({timeout_kw.lstrip(", ")})' if timeout_kw else f'{locator}.click()']
    if action == "fill":
        val = _q(args.get("value", ""))
        return [f'{locator}.fill({val}{timeout_kw})']
    if action == "press":
        key = _q(args.get("key", "Enter"))
        return [f'{locator}.press({key})']
    if action == "expect_visible":
        return [f'expect({locator}).to_be_visible({timeout_kw.lstrip(", ")})' if timeout_kw
                else f'expect({locator}).to_be_visible()']
    if action == "expect_text":
        val = _q(args.get("value", ""))
        return [f'expect({locator}).to_have_text({val}{timeout_kw})']
    if action == "expect_url":
        val = _q(args.get("value", ""))
        return [f'expect(page).to_have_url({val}{timeout_kw})']
    return [f'# TODO: unsupported action: {action}']


# ---------------------------------------------------------------------------
# bundles

@dataclass
class CaseEntry:
    id: int
    title: str
    module_path: str
    priority: str
    preconditions: str
    steps: list[str]
    expected: list[str]
    fc_id: str = ""
    selectors: list[dict] = field(default_factory=list)


@dataclass
class ModuleBundle:
    module_zh: str
    module_slug: str
    page_class: str
    feature: str
    cases: list[CaseEntry] = field(default_factory=list)


def _module_key(case: CaseEntry) -> str:
    parts = [p for p in (case.module_path or "").split("/") if p]
    if len(parts) >= 2:
        return parts[1]
    if parts:
        return parts[0]
    return "通用"


def _module_l1(case: CaseEntry) -> str:
    parts = [p for p in (case.module_path or "").split("/") if p]
    return parts[0] if parts else ""


def group_by_module(entries: list[CaseEntry], module_name: str) -> list[ModuleBundle]:
    bundles: dict[str, ModuleBundle] = {}
    for c in entries:
        key = _module_key(c)
        if key not in bundles:
            slug = slugify(key)
            bundles[key] = ModuleBundle(
                module_zh=key,
                module_slug=slug,
                page_class=class_name(slug) + "Page",
                feature=module_name or _module_l1(c) or key,
            )
        bundles[key].cases.append(c)
    return list(bundles.values())


# ---------------------------------------------------------------------------
# rendering

def render_page(bundle: ModuleBundle, base_url_path: str = "/") -> str:
    template = (TPL_DIR / "pages" / "page.py.tpl").read_text(encoding="utf-8")
    locator_lines = [
        "    # Concrete locators are inlined in test cases — they were captured by",
        "    # the explorer stage and proven to match the live DOM. This Page Object",
        "    # only owns navigation; add reusable business helpers here as needed.",
    ]
    actions = "    # No reusable actions generated — see cases/ for inline steps.\n    pass\n"
    return (
        template.replace("{{module_zh}}", bundle.module_zh)
        .replace("{{class_name}}", bundle.page_class)
        .replace("{{page_url}}", base_url_path)
        .replace("{{element_locators}}", "\n".join(locator_lines))
        .replace("{{action_methods}}", actions)
    )


def render_test(bundle: ModuleBundle, module_name: str) -> str:
    template = (TPL_DIR / "cases" / "test_case.py.tpl").read_text(encoding="utf-8")
    methods: list[str] = []
    used_names: set[str] = set()

    for case in bundle.cases:
        base = py_method_name(case.title)
        name = f"test_{base}"
        suffix = 1
        while name in used_names:
            suffix += 1
            name = f"test_{base}_{suffix}"
        used_names.add(name)

        # Generate UC ID from module + test name
        import hashlib
        uc_id = "UC-" + hashlib.sha1(f"{bundle.module_slug}/{name}".encode()).hexdigest()[:6].upper()
        fc_id = case.fc_id or ""

        decorators = [f'    @allure.title("{py_string(case.title)}")']
        # Dual tag: FC + UC
        tags = []
        if fc_id:
            tags.append(f'"{fc_id}"')
        tags.append(f'"{uc_id}"')
        decorators.append(f'    @allure.tag({", ".join(tags)})')
        prio = (case.priority or "").upper()
        if prio == "P0":
            decorators.append("    @allure.severity(allure.severity_level.CRITICAL)")
        elif prio == "P1":
            decorators.append("    @allure.severity(allure.severity_level.NORMAL)")
        if prio:
            decorators.append(f"    @pytest.mark.{prio.lower()}")

        body: list[str] = [
            '        """',
            f'        CaseID: {uc_id}',
        ]
        if fc_id:
            body.append(f'        FunctionCaseID: {fc_id}')
        body.append('        """')
        body.append(f"        page_obj = {bundle.page_class}(page)")
        body.append("        with allure.step('打开页面'):")
        body.append("            page_obj.open()")

        # Map step_idx -> step text for nicer allure labels
        step_text_by_idx: dict[int, str] = {}
        for i, text in enumerate(case.steps, 1):
            step_text_by_idx[i] = text

        # Sort selectors by step_idx so ordering matches the user's intent
        ordered = sorted(
            (s for s in case.selectors if s.get("ok")),
            key=lambda s: s.get("step_idx", 0),
        )
        if not ordered:
            body.append("        # No explored steps recorded — placeholder body.")
            body.append("        pytest.skip('explorer captured no steps for this case')")
        else:
            for sel in ordered:
                idx = sel.get("step_idx", 0)
                action = sel.get("action", "")
                args = sel.get("args", {}) or {}
                label = step_text_by_idx.get(idx) or f"step {idx}"
                body.append(f'        with allure.step("【{idx}】{py_string(label)}"):')
                for line in render_step_call(action, args):
                    body.append(f"            {line}")

        # Append expected as comments
        if case.expected:
            body.append("        # Expected outcomes (verified during exploration):")
            for j, exp in enumerate(case.expected, 1):
                body.append(f'        #   【{j}】{py_string(exp)}')

        methods.append(
            "\n".join(decorators)
            + f"\n    def {name}(self, page: Page, env):\n"
            + "\n".join(body)
            + "\n"
        )

    return (
        template.replace("{{module_zh}}", bundle.module_zh)
        .replace("{{feature}}", py_string(module_name or bundle.feature))
        .replace("{{story}}", py_string(bundle.module_zh))
        .replace("{{class_suffix}}", class_name(bundle.module_slug))
        .replace("{{page_module}}", f"{bundle.module_slug}_page")
        .replace("{{page_class}}", bundle.page_class)
        .replace("{{test_methods}}", "\n".join(methods) or "    pass\n")
    )


# ---------------------------------------------------------------------------
# write helpers

def write_static(out_root: Path, module_name: str):
    (out_root / "pages").mkdir(parents=True, exist_ok=True)
    (out_root / "cases").mkdir(parents=True, exist_ok=True)
    (out_root / "fixtures").mkdir(parents=True, exist_ok=True)
    (out_root / "traces").mkdir(parents=True, exist_ok=True)
    (out_root / "allure-results").mkdir(parents=True, exist_ok=True)

    copies = {
        "conftest.py": TPL_DIR / "conftest.py.tpl",
        "pytest.ini": TPL_DIR / "pytest.ini.tpl",
        "requirements.txt": ASSETS_DIR / "requirements.txt",
        "pages/__init__.py": TPL_DIR / "pages" / "__init__.py.tpl",
        "pages/base_page.py": TPL_DIR / "pages" / "base_page.py.tpl",
        "cases/__init__.py": TPL_DIR / "cases" / "__init__.py.tpl",
    }
    for rel, src in copies.items():
        (out_root / rel).write_text(src.read_text(encoding="utf-8"), encoding="utf-8")

    readme = (
        (TPL_DIR / "README.md.tpl")
        .read_text(encoding="utf-8")
        .replace("{{module_name}}", module_name)
    )
    (out_root / "README.md").write_text(readme, encoding="utf-8")

    fixtures_path = out_root / "fixtures" / "data.json"
    if not fixtures_path.exists():
        fixtures_path.write_text(
            json.dumps(
                {
                    "base_url": "http://localhost:3000",
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )


# ---------------------------------------------------------------------------
# driver

def load_explore(explore_dir: Path) -> tuple[list[CaseEntry], list[dict], list[dict]]:
    plan = json.loads((explore_dir / "plan.json").read_text(encoding="utf-8"))
    selectors = json.loads((explore_dir / "selectors.json").read_text(encoding="utf-8"))

    passed: list[CaseEntry] = []
    skipped: list[dict] = []
    blocked: list[dict] = []

    for c in plan.get("cases", []):
        entry = {
            "id": c["id"],
            "title": c.get("title", ""),
            "module_path": c.get("module_path", ""),
            "priority": c.get("priority", ""),
            "status": c.get("status", "pending"),
            "reason": c.get("reason", ""),
        }
        if c.get("status") == "passed":
            passed.append(
                CaseEntry(
                    id=c["id"],
                    title=c.get("title", ""),
                    module_path=c.get("module_path", ""),
                    priority=c.get("priority", ""),
                    preconditions=c.get("preconditions", ""),
                    steps=list(c.get("steps", [])),
                    expected=list(c.get("expected", [])),
                    fc_id=c.get("fc_id", ""),
                    selectors=list(selectors.get(str(c["id"]), [])),
                )
            )
        elif c.get("status") == "skipped":
            skipped.append(entry)
        elif c.get("status") == "blocked":
            blocked.append(entry)
        else:
            blocked.append({**entry, "reason": entry["reason"] or "未探索完成"})

    return passed, skipped, blocked


def generate(explore_dir: Path, module_name: str, out_root: Path) -> dict:
    passed, skipped, blocked = load_explore(explore_dir)
    bundles = group_by_module(passed, module_name)

    out_root.mkdir(parents=True, exist_ok=True)
    write_static(out_root, module_name)

    written: list[str] = []
    nodeids: list[dict] = []

    for bundle in bundles:
        page_path = out_root / "pages" / f"{bundle.module_slug}_page.py"
        page_path.write_text(render_page(bundle), encoding="utf-8")
        written.append(str(page_path.relative_to(out_root)))

        test_path = out_root / "cases" / f"test_{bundle.module_slug}.py"
        test_path.write_text(render_test(bundle, module_name), encoding="utf-8")
        written.append(str(test_path.relative_to(out_root)))

        used: set[str] = set()
        for case in bundle.cases:
            base = py_method_name(case.title)
            name = f"test_{base}"
            i = 1
            while name in used:
                i += 1
                name = f"test_{base}_{i}"
            used.add(name)
            import hashlib
            uc_id = "UC-" + hashlib.sha1(f"{bundle.module_slug}/{name}".encode()).hexdigest()[:6].upper()
            nodeids.append(
                {
                    "case_id": case.id,
                    "case_title": case.title,
                    "uc_id": uc_id,
                    "fc_id": case.fc_id,
                    "module_path": case.module_path,
                    "priority": case.priority,
                    "nodeid": f"cases/test_{bundle.module_slug}.py::Test{class_name(bundle.module_slug)}::{name}",
                }
            )

    return {
        "written": written,
        "nodeids": nodeids,
        "passed_count": len(passed),
        "skipped": skipped,
        "blocked": blocked,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--explore", type=Path, required=True, help="_explore directory")
    ap.add_argument("--module", dest="module_name", required=True)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    module_name = args.module_name

    if not (args.explore / "plan.json").exists():
        print(f"plan.json missing under {args.explore}", file=sys.stderr)
        return 2
    if not (args.explore / "selectors.json").exists():
        print(f"selectors.json missing under {args.explore}", file=sys.stderr)
        return 2

    summary = generate(args.explore, module_name, args.out)
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    sys.exit(main())
