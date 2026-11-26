# AI Engine (`ai_engine/`)

**Status:** Planned

## Responsibility
Implements THOLAN's **Hybrid Neuro-Symbolic Architecture**, combining neural language understanding with deterministic symbolic reasoning:
- `need_extraction/`: Tamil/English/Tanglish structured extraction of `NeedComponent`s and `CitizenAttribute`s with provenance tagging.
- `scheme_matching/`: Candidate retrieval and multi-scheme interaction resolution (exclusions, stacking, caps).
- `eligibility_engine/`: Deterministic 3-valued (`PASS`, `FAIL`, `UNKNOWN`) rule evaluation.
- `residual_need_engine/`: Component-level residual-need computation and 4-category gap diagnosis.

**Invariant:** LLMs never independently decide eligibility or calculate benefits.

