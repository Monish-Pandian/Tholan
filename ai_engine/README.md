# AI Engine (`ai_engine/`)

**Status:** Planned

## Responsibility
Implements THOLAN's **Hybrid Neuro-Symbolic Architecture** in **plain JavaScript (ES Modules)** with **Zod** runtime contracts and **JSDoc** annotations, combining neural language understanding with deterministic symbolic reasoning:
- `contracts/`: Canonical Zod schemas and JSDoc typedefs (`NeedComponent`, `CitizenAttribute`, `ResidualNeedResult`, rule ASTs).
- `need_extraction/`: Tamil/English/Tanglish structured LLM extraction of `NeedComponent`s and `CitizenAttribute`s with Zod validation and provenance tagging.
- `scheme_matching/`: Candidate retrieval and deterministic multi-scheme interaction resolution (exclusions, stacking, caps).
- `eligibility_engine/`: Deterministic 3-valued (`ELIGIBLE`/`PASS`, `INELIGIBLE`/`FAIL`, `UNKNOWN`) rule evaluation.
- `residual_need_engine/`: Integer-safe component-level residual-need computation and 4-category gap diagnosis.

**Invariant:** LLMs never independently decide eligibility or calculate benefits.

