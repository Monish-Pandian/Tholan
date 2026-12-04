# Backend (`backend/`)

**Status:** Phase 1 Foundation Implemented (Health API & Dual MongoDB Setup)

## Responsibility
**Node.js + Express.js (plain JavaScript, ES Modules)** application server using **MongoDB + Mongoose** and **Zod** runtime validation:
- Express initialization, Helmet security headers, CORS, API rate limiting, 64KB JSON size limit, and structured JSON logging.
- Zod request validation middleware, 404 handler, and centralized operational error handling.
- Dual independent Mongoose connections (`tholan_operational` and `janaswara_analytical`) with graceful shutdown.
- Health reporting endpoint (`GET /api/v1/health`) exposing sanitized application, server, and database connection statuses.
- *(Planned in later phases)*: JWT RBAC, citizen sessions, consent ledger, LLM orchestration, and anonymisation gateway.

## Structure
```text
backend/
├── package.json              # "type": "module"
└── src/
    ├── app.js                # Express app factory & middleware pipeline
    ├── server.js             # HTTP server bootstrap & graceful shutdown
    ├── config/               # env.js (Zod-validated environment config)
    ├── database/             # connections.js (independent operational & analytical Mongoose pools)
    ├── middleware/           # validate.js, rateLimiter.js, requestLogger.js, notFound.js, errorHandler.js
    ├── modules/health/       # health.schema.js, health.controller.js, health.routes.js
    ├── routes/               # index.js (/api/v1 router)
    ├── services/             # health.service.js
    └── utils/                # asyncHandler.js, errors.js, logger.js
```
