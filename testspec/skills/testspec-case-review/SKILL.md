---
name: testspec-case-review
description: Review TestSpec analysis, test plan, functional cases, API cases, UI cases, task progress, execution evidence, and archive readiness.
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
---

# TestSpec Case Review

Use this skill before execution and before archive.

## Review Dimensions

- Analysis completeness.
- Test plan executability.
- Functional case coverage.
- API case coverage and contract quality.
- UI case coverage and Playwright executability.
- FC/AC/UC traceability.
- `.case-index.json` consistency.
- `tasks.md` specificity and progress accuracy.
- Execution evidence quality.
- Risk closure and blockers.

## Severity

- Critical: missing mandatory artifact, unlinked AC/UC, unexecuted P0 risk, fabricated case ID, invalid Scenario heading, completed task without evidence.
- Warning: weak verification point, missing negative/boundary case, unclear data preparation, partial evidence, missing regression explanation.
- Suggestion: naming, organization, duplicate reduction, report clarity.

## Output

Return:

- Summary table.
- Critical issues.
- Warnings.
- Suggestions.
- Final assessment: ready/not ready for next stage.
