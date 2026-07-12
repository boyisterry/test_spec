---
name: api-case-execution
description: Execute TestSpec API cases with temporary HTTP calls or project clients, record evidence, debug failures, and update tasks.md without creating persistent automation scripts.
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
---

# API Case Execution

Use this skill to execute API cases from a TestSpec change.

## Inputs

- `analysis.md`
- `test_plan.md`
- `testspec/changes/<change>/specs/api_case/spec.md`
- `api_case/<一级模块>/<二级子模块>.md`
- `tasks.md`
- environment/auth/data instructions from the user or project docs.

## Execution Rules

- Use temporary requests, curl/httpie-style calls, project clients, or existing test utilities.
- Record request, response, status code, business code, headers, logs, database checks, and cleanup result.
- Classify failures as environment, data, contract, implementation, product, unclear requirement, or blocker.
- Mark a checkbox done only when the referenced case was executed or explicitly verified.

## Prohibited

- Persistent API automation framework files.
- New shell scripts as test artifacts.
- Hard-coded credentials, tokens, or real sensitive data.
- Destructive calls without cleanup or user confirmation.
