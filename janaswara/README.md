# JANASWARA (`janaswara/`)

**Status:** Planned

## Responsibility
The **Collective Intelligence and Policy Innovation Engine** inside THOLAN, implemented in **plain JavaScript (ES Modules)** as an isolated background worker operating strictly on consent-given, data-minimised, pseudonymised records from the `janaswara_analytical` MongoDB database:
- `worker.js`: Standalone Node.js batch worker (kept off the Express citizen-facing event loop).
- `aggregation/`: MongoDB Aggregation Pipelines, demographic/geographic clustering, and $k$-anonymity small-group suppression ($k \ge 10$).
- `gap_analysis/`: Cross-citizen analysis of residual needs and why existing schemes fail to cover them.
- `policy_recommendation/`: Structured, evidence-backed policy proposal generation (`reviewStatus: 'PENDING_REVIEW'`) for human expert review.
