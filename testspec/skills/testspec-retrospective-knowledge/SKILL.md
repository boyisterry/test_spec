---
name: testspec-retrospective-knowledge
description: Produce the final TestSpec recap and prepare knowledge graph candidates from cases, execution evidence, defects, risks, and lessons.
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
---

# TestSpec Retrospective And Knowledge

Use this skill after case generation, execution, or archive review.

## Inputs

- analysis and test plan.
- functional/API/UI cases.
- `tasks.md` progress.
- execution evidence.
- defects, blockers, retest notes, and user confirmations.

## Outputs

- Overall conclusion.
- Coverage recap.
- API execution conclusion.
- UI execution conclusion.
- Defects, blockers, residual risks.
- Candidate knowledge nodes grouped by domain, entity, field, state-machine, process, rule, contract, risk, term, and lesson.

## Guardrails

- Knowledge nodes are candidates until the user confirms them.
- Conflicts in `knowledge/` must be surfaced and resolved by the user.
- Do not silently overwrite existing knowledge.
