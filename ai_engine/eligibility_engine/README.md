# Deterministic Eligibility Engine (`ai_engine/eligibility_engine/`)

**Status:** Planned

## Responsibility
Pure Python deterministic rule evaluator that checks citizen attributes against verified scheme eligibility predicates:
- Uses 3-valued logic: `PASS`, `FAIL`, `UNKNOWN`.
- Treats `inferred` attributes as `UNKNOWN` until explicitly confirmed.
- Outputs auditable predicate traces showing which conditions passed, failed, or remain unverified.
- Never uses LLMs to determine eligibility.

