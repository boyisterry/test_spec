## ADDED Requirements
### Requirement: Parser SHALL accept change deltas
The parser SHALL accept change deltas without manual edits.

#### Scenario: Validate change delta
- **GIVEN** a change delta spec
- **WHEN** a developer runs testspec validate
- **THEN** validation succeeds without section errors
