---
name: testspec-leader-coordination
description: Coordinate the complete TestSpec multi-agent workflow from change selection through analysis, case generation, review, API/UI execution, retrospective, and knowledge archival.
license: MIT
compatibility: Requires testspec runtime service.
metadata:
  author: testspec
  version: "1.0"
---

# TestSpec Leader Coordination

Use this skill when leading a multi-agent TestSpec run.

## Stage Order

1. Select or create the change.
2. Ask `test-analysis-agent` to produce `analysis.md` and `test_plan.md`.
3. Ask `case-writer-agent` to generate functional, API, UI, and task artifacts.
4. Ask `case-review-agent` to review completeness and traceability.
5. Ask `api-executor-agent` and `ui-executor-agent` to execute runnable cases.
6. Ask `case-review-agent` for final verification.
7. Ask `retrospective-knowledge-agent` for recap and knowledge candidates.

## Hard Gates

- Analysis and test plan must exist before any case generation.
- API/UI special coverage tables must exist before downstream generation.
- Function cases must exist before UI cases.
- AC/UC cases must link to FC cases.
- Execution tasks must not be marked complete without evidence.
- Knowledge archival requires explicit user confirmation.

## Handoff Contract

Every delegation should include:

- change name;
- files to read;
- files the agent may write;
- expected output structure;
- known blockers and assumptions.
