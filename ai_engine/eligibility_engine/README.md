# Deterministic Eligibility Engine (`ai_engine/eligibility_engine/`)

**Status:** Planned

## Responsibility
Pure **plain JavaScript (ES Modules)** deterministic rule evaluator (with JSDoc annotations and Zod contract validation) that checks citizen attributes against verified scheme eligibility predicates:
- Uses 3-valued Kleene logic: `ELIGIBLE` (`PASS`), `INELIGIBLE` (`FAIL`), `UNKNOWN`.
- Coerces `inferred` attributes to `UNKNOWN` until explicitly confirmed.
- Uses strict equality (`===`) and type-guarded numeric comparisons to prevent JavaScript coercion bugs.
- Outputs auditable predicate traces showing which conditions passed, failed, or remain unverified.
- Never uses LLMs to determine eligibility.

