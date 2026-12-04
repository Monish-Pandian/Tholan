# Frontend (`frontend/`)

**Status:** Phase 1 Foundation Implemented (Vite + React + Bootstrap Landing & Health Status)

## Responsibility
Provides the **React.js + Vite + Bootstrap** user interface in **plain JavaScript (ES Modules)**:
- **Phase 1 (Implemented):** Clean landing page displaying THOLAN, REST `apiClient`/`healthService`, `useHealthStatus` hook, and live `HealthStatusCard` backed by `GET /api/v1/health`.
- **Planned (Later Phases):** Bilingual (Tamil and English) citizen conversation view, dual-consent controls, transparent eligibility breakdown, residual-need visualisation, and JANASWARA Policy Dashboard.

## Structure
```text
frontend/
├── package.json
├── vite.config.js
├── index.html
└── src/
    ├── main.jsx
    ├── App.jsx
    ├── assets/styles.css
    ├── components/HealthStatusCard.jsx
    ├── hooks/useHealthStatus.js
    ├── pages/LandingPage.jsx
    └── services/
        ├── apiClient.js
        └── healthService.js
```
