---
name: test-analysis-planning
description: Produce TestSpec analysis.md and test_plan.md, including scope, risks, module mapping, API/UI special coverage tables, data, environment, and open questions.
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
---

# Test Analysis Planning

Use this skill for the first TestSpec gate.

## Inputs

- User request and business goal.
- PRD, design, API docs, code, meetings, historical defects.
- Existing `knowledge/` nodes and TestSpec artifacts.

## Outputs

- `testspec/changes/<change>/analysis.md`
- `testspec/changes/<change>/test_plan.md`

## Required Analysis Sections

- Product background.
- Function point breakdown with independently testable points.
- Impact and regression scope mapped to executable first-level and second-level modules.
- Integration scope.
- Asset-loss analysis.
- Compatibility analysis.
- Environment preparation.
- Data preparation.
- Performance considerations.
- Open questions.

## Required Test Plan Sections

- Test target.
- Involved systems, modules, pages, APIs, and data links.
- Functional, UI, API, integration, and regression scope.
- Environment, role, permission, and data preparation.
- Execution order and entry criteria.
- Done criteria.
- Risks and pending confirmations.

## Special Coverage Tables

`analysis.md` must include two explicit tables:

### API Side

Columns: interface/business flow, boundary, format, nullability, enum, security, combination, pagination, compatibility, idempotency, notes.

### UI Side

Columns: page/component/flow, boundary, concurrency, exception, permission, compatibility, common validation, notes.

Downstream generators use these tables as hard gates.

## Guardrails

- Do not invent business rules, limits, roles, field constraints, API contracts, URLs, or data paths.
- Mark unknowns as `待确认`.
- Do not generate cases in this stage.
