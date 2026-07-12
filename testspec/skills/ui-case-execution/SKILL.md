---
name: ui-case-execution
description: Execute TestSpec UI cases with Playwright-style browser tooling, record evidence, debug failures, and update tasks.md without creating persistent UI automation scripts.
license: MIT
compatibility: Requires testspec runtime service and browser tooling.
metadata:
  author: testspec
  version: "1.0"
---

# UI Case Execution

Use this skill to execute UI cases from a TestSpec change.

## Inputs

- `analysis.md`
- `test_plan.md`
- functional case files.
- `testspec/changes/<change>/specs/ui_case/spec.md`
- `ui_case/<一级模块>/<二级子模块>.md`
- `tasks.md`
- URL, role, login state, data, and browser access.

## Execution Rules

- Use Playwright-style browser tools step by step.
- Prefer role, label, placeholder, visible text, test-id, and URL locators.
- Record URL, page state, element state, network call, console issue, screenshot path, and DB/log check when available.
- Classify failures as environment, auth, data, selector, implementation, product, unclear requirement, or blocker.
- Mark a checkbox done only when evidence exists.

## Prohibited

- pytest, POM, Playwright Python/TypeScript, or persistent UI automation files.
- Fabricated URLs, credentials, selectors, or UI IDs.
- Completing tasks blocked by missing environment or login state.
