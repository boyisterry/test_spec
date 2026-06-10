"""Interactive Playwright explorer — v2 core.

Workflow (driven by Claude in conversation):

    1. init      — load parsed cases, write plan.json
    2. open      — launch browser, navigate to start URL, persist storage_state
    3. step      — execute ONE action (click/fill/expect_visible/...) against
                   the saved storage_state; on success screenshot + record
                   selector; on failure return structured error so Claude can
                   try the next locator strategy.
    4. mark      — set a case status (passed/blocked/skipped) with reason
    5. close     — final cleanup

Each invocation is a fresh Python subprocess; state survives via:
    _explore/storage_state.json   # cookies + localStorage
    _explore/plan.json            # case status + step pointers
    _explore/selectors.json       # case_id -> [{step, strategy, locator, ...}]
    _explore/trace.jsonl          # append-only event log
    _explore/screenshots/         # case<id>_step<n>_<status>.png

Usage examples:

    python explorer.py init --dir _explore --cases cases.json
    python explorer.py open --dir _explore --url https://example.com --channel chrome
    python explorer.py step --dir _explore --case 1 --idx 2 \
        --action click --strategy role --role button --name 提交
    python explorer.py mark --dir _explore --case 1 --status passed
    python explorer.py close --dir _explore

All commands print a single-line JSON status object.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import traceback
from pathlib import Path

# Lazy-imported inside commands so `init` works before playwright is installed.


# ---------------------------------------------------------------------------
# io

def emit(payload: dict) -> int:
    print(json.dumps(payload, ensure_ascii=False))
    return 0 if payload.get("ok") else 1


def load_json(path: Path, default):
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def append_jsonl(path: Path, record: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")


# ---------------------------------------------------------------------------
# paths

def explore_paths(dir_: Path) -> dict:
    return {
        "root": dir_,
        "plan": dir_ / "plan.json",
        "selectors": dir_ / "selectors.json",
        "trace": dir_ / "trace.jsonl",
        "state": dir_ / "storage_state.json",
        "shots": dir_ / "screenshots",
        "config": dir_ / "config.json",
    }


# ---------------------------------------------------------------------------
# commands

def cmd_init(args) -> int:
    paths = explore_paths(args.dir)
    paths["root"].mkdir(parents=True, exist_ok=True)
    paths["shots"].mkdir(exist_ok=True)

    cases = load_json(args.cases, [])
    if not isinstance(cases, list):
        return emit({"ok": False, "error": "cases.json must be a list"})

    plan = {
        "created_at": time.time(),
        "cases": [
            {
                "id": i + 1,
                "title": c.get("title", ""),
                "module_path": c.get("module_path", ""),
                "priority": c.get("priority", ""),
                "fc_id": c.get("fc_id", ""),
                "steps": c.get("steps", []),
                "expected": c.get("expected", []),
                "preconditions": c.get("preconditions", ""),
                "status": "pending",
                "reason": "",
                "current_step": 0,
            }
            for i, c in enumerate(cases)
        ],
    }
    save_json(paths["plan"], plan)
    save_json(paths["selectors"], {})
    save_json(paths["config"], {
        "channel": args.channel or "chrome",
        "headless": args.headless,
        "device": args.device or "",
        "default_url": args.url or "",
    })
    return emit({
        "ok": True,
        "plan": str(paths["plan"]),
        "case_count": len(plan["cases"]),
    })


def _launch(playwright, config: dict, state_path: Path):
    channel = config.get("channel") or None
    headless = bool(config.get("headless", False))
    device = config.get("device") or None

    browser = playwright.chromium.launch(channel=channel, headless=headless)

    context_args: dict = {}
    if device and device in playwright.devices:
        context_args.update(playwright.devices[device])
    context_args["ignore_https_errors"] = True
    context_args["locale"] = "zh-CN"
    if state_path.exists():
        context_args["storage_state"] = str(state_path)

    context = browser.new_context(**context_args)
    return browser, context


def cmd_open(args) -> int:
    from playwright.sync_api import sync_playwright

    paths = explore_paths(args.dir)
    config = load_json(paths["config"], {})
    if args.url:
        config["default_url"] = args.url
    if args.channel:
        config["channel"] = args.channel
    if args.device:
        config["device"] = args.device
    config["headless"] = bool(args.headless)
    save_json(paths["config"], config)

    target = args.url or config.get("default_url")
    if not target:
        return emit({"ok": False, "error": "no URL provided (use --url or set default_url)"})

    try:
        with sync_playwright() as p:
            browser, context = _launch(p, config, paths["state"])
            page = context.new_page()
            page.goto(target, wait_until="domcontentloaded", timeout=20000)
            shot = paths["shots"] / "open.png"
            page.screenshot(path=str(shot), full_page=False)
            context.storage_state(path=str(paths["state"]))
            url_now = page.url
            title = page.title()
            browser.close()
    except Exception as e:
        return emit({"ok": False, "error": f"open failed: {e}", "traceback": traceback.format_exc(limit=3)})

    append_jsonl(paths["trace"], {"event": "open", "url": target, "final_url": url_now, "title": title})
    return emit({"ok": True, "url": url_now, "title": title, "screenshot": str(shot)})


def _build_locator(page, action_args: dict):
    """Resolve a Playwright Locator from a strategy + parameters dict."""
    strategy = action_args.get("strategy", "role")
    if strategy == "role":
        role = action_args["role"]
        name = action_args.get("name")
        return page.get_by_role(role, name=name) if name else page.get_by_role(role)
    if strategy == "label":
        return page.get_by_label(action_args["label"])
    if strategy == "placeholder":
        return page.get_by_placeholder(action_args["placeholder"])
    if strategy == "text":
        return page.get_by_text(action_args["text"], exact=action_args.get("exact", False))
    if strategy == "test_id":
        return page.get_by_test_id(action_args["test_id"])
    if strategy == "css":
        return page.locator(action_args["css"])
    raise ValueError(f"unknown strategy: {strategy}")


def _execute_action(page, action: str, locator, action_args: dict):
    from playwright.sync_api import expect

    if action == "click":
        locator.click(timeout=action_args.get("timeout", 5000))
    elif action == "fill":
        locator.fill(action_args["value"], timeout=action_args.get("timeout", 5000))
    elif action == "press":
        locator.press(action_args.get("key", "Enter"))
    elif action == "expect_visible":
        expect(locator).to_be_visible(timeout=action_args.get("timeout", 5000))
    elif action == "expect_text":
        expect(locator).to_have_text(action_args["value"], timeout=action_args.get("timeout", 5000))
    elif action == "expect_url":
        expect(page).to_have_url(action_args["value"], timeout=action_args.get("timeout", 5000))
    elif action == "wait_timeout":
        page.wait_for_timeout(int(action_args.get("ms", 1000)))
    elif action == "goto":
        page.goto(action_args["url"], wait_until="domcontentloaded")
    else:
        raise ValueError(f"unknown action: {action}")


def cmd_step(args) -> int:
    from playwright.sync_api import sync_playwright

    paths = explore_paths(args.dir)
    config = load_json(paths["config"], {})
    plan = load_json(paths["plan"], {"cases": []})
    selectors = load_json(paths["selectors"], {})

    case = next((c for c in plan["cases"] if c["id"] == args.case), None)
    if case is None:
        return emit({"ok": False, "error": f"case {args.case} not found"})

    action_args = json.loads(args.args) if args.args else {}
    action_args.update({k: v for k, v in (("strategy", args.strategy),) if v})
    if args.role: action_args["role"] = args.role
    if args.name: action_args["name"] = args.name
    if args.label: action_args["label"] = args.label
    if args.placeholder: action_args["placeholder"] = args.placeholder
    if args.text: action_args["text"] = args.text
    if args.test_id: action_args["test_id"] = args.test_id
    if args.css: action_args["css"] = args.css
    if args.value is not None: action_args["value"] = args.value
    if args.url: action_args["url"] = args.url

    case_key = str(case["id"])
    selectors.setdefault(case_key, [])
    step_record = {
        "step_idx": args.idx,
        "action": args.action,
        "strategy": action_args.get("strategy"),
        "args": action_args,
        "ok": False,
        "error": None,
        "screenshot": None,
        "ts": time.time(),
    }

    try:
        with sync_playwright() as p:
            browser, context = _launch(p, config, paths["state"])
            page = context.pages[0] if context.pages else context.new_page()
            if not context.pages:
                page = context.new_page()
                if config.get("default_url"):
                    page.goto(config["default_url"], wait_until="domcontentloaded")

            if args.action != "goto":
                locator = _build_locator(page, action_args)
            else:
                locator = None

            _execute_action(page, args.action, locator, action_args)

            shot = paths["shots"] / f"case{case['id']}_step{args.idx}_ok.png"
            page.screenshot(path=str(shot), full_page=False)
            context.storage_state(path=str(paths["state"]))
            step_record["ok"] = True
            step_record["screenshot"] = str(shot)
            url_now = page.url
            browser.close()
    except Exception as e:
        step_record["error"] = f"{type(e).__name__}: {e}"
        try:
            shot = paths["shots"] / f"case{case['id']}_step{args.idx}_fail.png"
            with sync_playwright() as p:
                browser, context = _launch(p, config, paths["state"])
                page = context.pages[0] if context.pages else context.new_page()
                page.screenshot(path=str(shot), full_page=False)
                browser.close()
            step_record["screenshot"] = str(shot)
        except Exception:
            pass
        url_now = None

    append_jsonl(paths["trace"], {"event": "step", "case_id": case["id"], **step_record})

    if step_record["ok"]:
        existing = next((s for s in selectors[case_key] if s["step_idx"] == args.idx), None)
        if existing:
            existing.update(step_record)
        else:
            selectors[case_key].append(step_record)
        case["current_step"] = max(case.get("current_step", 0), args.idx)
        save_json(paths["selectors"], selectors)
        save_json(paths["plan"], plan)
        return emit({"ok": True, "url": url_now, "screenshot": step_record["screenshot"]})
    return emit({
        "ok": False,
        "error": step_record["error"],
        "screenshot": step_record["screenshot"],
        "hint": "try next strategy: role -> label -> text -> test_id -> css",
    })


def cmd_mark(args) -> int:
    paths = explore_paths(args.dir)
    plan = load_json(paths["plan"], {"cases": []})
    case = next((c for c in plan["cases"] if c["id"] == args.case), None)
    if case is None:
        return emit({"ok": False, "error": f"case {args.case} not found"})
    case["status"] = args.status
    case["reason"] = args.reason or ""
    save_json(paths["plan"], plan)
    append_jsonl(paths["trace"], {"event": "mark", "case_id": args.case, "status": args.status, "reason": args.reason or ""})
    return emit({"ok": True, "case": args.case, "status": args.status})


def cmd_close(args) -> int:
    paths = explore_paths(args.dir)
    plan = load_json(paths["plan"], {"cases": []})
    counts = {"pending": 0, "passed": 0, "blocked": 0, "skipped": 0}
    for c in plan["cases"]:
        counts[c["status"]] = counts.get(c["status"], 0) + 1
    append_jsonl(paths["trace"], {"event": "close", "counts": counts, "ts": time.time()})
    return emit({"ok": True, "counts": counts})


def cmd_status(args) -> int:
    paths = explore_paths(args.dir)
    plan = load_json(paths["plan"], {"cases": []})
    selectors = load_json(paths["selectors"], {})
    summary = []
    for c in plan["cases"]:
        summary.append({
            "id": c["id"],
            "title": c["title"],
            "priority": c["priority"],
            "status": c["status"],
            "current_step": c.get("current_step", 0),
            "step_count": len(c.get("steps", [])),
            "selectors_recorded": len(selectors.get(str(c["id"]), [])),
        })
    return emit({"ok": True, "cases": summary})


# ---------------------------------------------------------------------------
# entry

def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", type=Path, required=False, default=Path("_explore"))
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_init = sub.add_parser("init")
    p_init.add_argument("--cases", type=Path, required=True, help="parsed cases JSON")
    p_init.add_argument("--url", help="default base URL")
    p_init.add_argument("--channel", default="chrome")
    p_init.add_argument("--device", help="e.g. 'iPhone 13' for H5")
    p_init.add_argument("--headless", action="store_true")
    p_init.set_defaults(func=cmd_init)

    p_open = sub.add_parser("open")
    p_open.add_argument("--url")
    p_open.add_argument("--channel")
    p_open.add_argument("--device")
    p_open.add_argument("--headless", action="store_true")
    p_open.set_defaults(func=cmd_open)

    p_step = sub.add_parser("step")
    p_step.add_argument("--case", type=int, required=True)
    p_step.add_argument("--idx", type=int, required=True)
    p_step.add_argument("--action", required=True,
                        choices=["click", "fill", "press", "expect_visible",
                                 "expect_text", "expect_url", "wait_timeout", "goto"])
    p_step.add_argument("--strategy",
                        choices=["role", "label", "placeholder", "text", "test_id", "css"])
    p_step.add_argument("--role")
    p_step.add_argument("--name")
    p_step.add_argument("--label")
    p_step.add_argument("--placeholder")
    p_step.add_argument("--text")
    p_step.add_argument("--test-id", dest="test_id")
    p_step.add_argument("--css")
    p_step.add_argument("--value", help="value for fill/expect_text/expect_url")
    p_step.add_argument("--url", help="for action=goto")
    p_step.add_argument("--args", help="extra JSON, merged into action args")
    p_step.set_defaults(func=cmd_step)

    p_mark = sub.add_parser("mark")
    p_mark.add_argument("--case", type=int, required=True)
    p_mark.add_argument("--status", required=True,
                        choices=["pending", "passed", "blocked", "skipped"])
    p_mark.add_argument("--reason", default="")
    p_mark.set_defaults(func=cmd_mark)

    p_close = sub.add_parser("close")
    p_close.set_defaults(func=cmd_close)

    p_status = sub.add_parser("status")
    p_status.set_defaults(func=cmd_status)

    args = ap.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
