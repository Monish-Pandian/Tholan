# Scheme Matching & Interaction Resolution (`ai_engine/scheme_matching/`)

**Status:** Planned

## Responsibility
Deterministic module that maps extracted `NeedComponent`s to verified schemes in `knowledge_base/` and resolves multi-scheme interactions before benefit calculation:
- Mutual exclusions (`mutually_exclusive_with`).
- Scheme stacking rules and shared benefit caps (`stacking_group`, `annual_cap_group`).
- Purpose restrictions, academic-year validity, and payment conditions.
- Prevention of double-counting across overlapping benefits.

