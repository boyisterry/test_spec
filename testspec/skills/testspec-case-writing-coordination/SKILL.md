---
name: testspec-case-writing-coordination
description: Coordinate functional, API, UI, and tasks.md case generation using TestSpec artifacts and built-in case generation skills.
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
---

# TestSpec Case Writing Coordination

Use this skill when generating or updating TestSpec cases after analysis is complete.

## Sequence

1. Read `analysis.md` and `test_plan.md`.
2. Run knowledge precheck and format precheck.
3. Generate functional cases with `gen-req-test-cases`.
4. Generate API cases with `api-test-case-generator`.
5. Generate UI cases with `ui-playwright-test`.
6. Write `tasks.md`.
7. Update `.case-index.json` and all FC/AC/UC links.

## Split Rule

Split by first-level module when:

- first-level module count is at least 2;
- estimated functional cases exceed 30;
- estimated API cases exceed 20;
- estimated UI cases exceed 10.

Each split must declare the module, owned files, expected case IDs, and merge contract.

## Required Artifacts

- `testspec/changes/<change>/specs/function_case/spec.md`
- `function_case/<一级模块>/<二级子模块>.md`
- `testspec/changes/<change>/specs/api_case/spec.md`
- `api_case/<一级模块>/<二级子模块>.md`
- `testspec/changes/<change>/specs/ui_case/spec.md`
- `ui_case/<一级模块>/<二级子模块>.md`
- `testspec/changes/<change>/tasks.md`
- `.case-index.json`

## Guardrails

- No CSV functional cases.
- No persistent API/UI execution scripts.
- No fabricated AC/UC IDs when required inputs are missing.
- Every case must include data preparation, operation steps, and verification points.
