# Backend (`backend/`)

**Status:** Planned

## Responsibility
**Python + FastAPI** application server that orchestrates:
- Session lifecycle and **dual independent consent enforcement** (Consent 1 for THOLAN assistance; Consent 2 for JANASWARA secondary analysis).
- API routing between the frontend, `ai_engine/`, `knowledge_base/`, and `janaswara/`.
- **Minimisation & Pseudonymisation Gateway** separating the operational PostgreSQL store from the isolated JANASWARA analytical PostgreSQL store.

