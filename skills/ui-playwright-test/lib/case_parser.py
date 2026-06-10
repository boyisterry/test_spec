"""Parse a功能用例脑图 markdown into structured cases.

Expected module-based mind-map file format (see schemas/testspec/templates/function_case.md):

    ### <一级模块>
    #### <二级子模块>
    - 验证<具体对象>
      - 目录/模块: <模块路径>
      - 测试类型: <正向/异常/边界/业务规则>
      - 优先级: <P0/P1/P2>
      - 负责人: ...
      - UI自动化: ...
      - 前置条件: ...
      - 步骤描述:
        - 【1】...
        - 【2】...
      - 预期结果:
        - 【1】...
        - 【2】...

CLI:
    python case_parser.py <mindmap.md> [--json]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass, field, asdict
from pathlib import Path
from typing import Iterable


HEAD_L1 = re.compile(r"^###\s+(?!#)(.+?)\s*$")
HEAD_L2 = re.compile(r"^####\s+(?!#)(.+?)\s*$")
CASE_LINE = re.compile(r"^- 验证(.+?)\s*$")
KV_LINE = re.compile(r"^\s+- ([^:：]+)[:：]\s*(.*?)\s*$")
LIST_HEADER = re.compile(r"^\s+- (步骤描述|预期结果|前置条件)[:：]\s*$")
NUMBERED = re.compile(r"^\s+- 【(\d+)】\s*(.+?)\s*$")
TITLE_LINE = re.compile(r"^##\s+(.+?)功能测试用例\s*$")
FC_ID_PATTERN = re.compile(r"\bFC-[A-Z0-9]{4,}")


@dataclass
class FunctionCase:
    title: str
    fc_id: str = ""
    requirement: str = ""
    module_l1: str = ""
    module_l2: str = ""
    module_path: str = ""
    case_type: str = ""
    priority: str = ""
    owner: str = ""
    preconditions: str = ""
    steps: list[str] = field(default_factory=list)
    expected: list[str] = field(default_factory=list)
    ui_automation_raw: str = ""

    @property
    def feature(self) -> str:
        return self.requirement or self.module_l1

    @property
    def story(self) -> str:
        return self.module_l2 or self.module_l1

    def to_dict(self) -> dict:
        return asdict(self)


def parse(text: str) -> list[FunctionCase]:
    lines = text.splitlines()
    requirement = ""
    l1 = l2 = ""
    cases: list[FunctionCase] = []
    current: FunctionCase | None = None
    list_field: str | None = None

    def flush():
        nonlocal current, list_field
        if current is not None:
            cases.append(current)
        current = None
        list_field = None

    for raw in lines:
        if not raw.strip():
            continue
        m = TITLE_LINE.match(raw)
        if m:
            requirement = m.group(1).strip()
            continue
        m = HEAD_L1.match(raw)
        if m:
            flush()
            l1 = m.group(1).strip()
            l2 = ""
            continue
        m = HEAD_L2.match(raw)
        if m:
            flush()
            l2 = m.group(1).strip()
            continue
        m = CASE_LINE.match(raw)
        if m and not raw.startswith(" "):
            flush()
            current = FunctionCase(
                title=f"验证{m.group(1).strip()}",
                requirement=requirement,
                module_l1=l1,
                module_l2=l2,
                module_path=f"{l1}/{l2}".strip("/"),
            )
            list_field = None
            continue
        if current is None:
            continue
        m = LIST_HEADER.match(raw)
        if m:
            list_field = m.group(1)
            if list_field == "步骤描述":
                current.steps = []
            elif list_field == "预期结果":
                current.expected = []
            elif list_field == "前置条件":
                # also supports inline kv with empty value followed by numbered list
                current.preconditions = ""
            continue
        m = NUMBERED.match(raw)
        if m and list_field:
            content = m.group(2).strip()
            if list_field == "步骤描述":
                current.steps.append(content)
            elif list_field == "预期结果":
                current.expected.append(content)
            elif list_field == "前置条件":
                current.preconditions = (current.preconditions + "; " + content).strip("; ")
            continue
        m = KV_LINE.match(raw)
        if m:
            key = m.group(1).strip()
            value = m.group(2).strip()
            list_field = None
            if key in ("目录/模块", "目录", "模块"):
                current.module_path = value or current.module_path
            elif key in ("用例ID", "用例编号", "功能用例ID", "FunctionCaseID"):
                m_fc = FC_ID_PATTERN.search(value)
                if m_fc:
                    current.fc_id = m_fc.group(0)
            elif key in ("测试类型", "类型"):
                current.case_type = value
            elif key == "优先级":
                current.priority = value
            elif key == "负责人":
                current.owner = value
            elif key == "前置条件":
                current.preconditions = value
            elif key == "UI自动化":
                current.ui_automation_raw = value
            elif key == "步骤描述":
                list_field = "步骤描述"
                current.steps = []
            elif key == "预期结果":
                list_field = "预期结果"
                current.expected = []
            continue

    flush()
    return cases


def select_for_ui(cases: Iterable[FunctionCase]) -> list[FunctionCase]:
    selected = []
    for c in cases:
        prio = (c.priority or "").upper()
        if prio == "P0":
            selected.append(c)
        elif prio == "P1" and "异常" not in c.case_type:
            selected.append(c)
    return selected


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("path", type=Path)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--ui-only", action="store_true", help="filter for UI-suitable cases")
    args = ap.parse_args()

    if not args.path.exists():
        print(f"file not found: {args.path}", file=sys.stderr)
        return 2

    text = args.path.read_text(encoding="utf-8")
    cases = parse(text)
    if args.ui_only:
        cases = select_for_ui(cases)

    if args.json:
        print(json.dumps([c.to_dict() for c in cases], ensure_ascii=False, indent=2))
    else:
        for i, c in enumerate(cases, 1):
            print(f"[{i}] [{c.priority}] {c.title}  ({c.module_path})")
            for s in c.steps:
                print(f"    · {s}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
