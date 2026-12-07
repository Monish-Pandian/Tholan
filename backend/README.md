# Backend (`backend/`)

**Status:** Phase 2 Stage 1 Implemented & Remediated (Health API, Dual MongoDB Setup & Foundational Scheme Knowledge Layer)

## Responsibility
**Node.js + Express.js (plain JavaScript, ES Modules)** application server using **MongoDB + Mongoose** and **Zod** runtime validation:
- Express initialization, Helmet security headers, CORS, API rate limiting, 64KB JSON size limit, and structured JSON logging.
- Zod request validation middleware, 404 handler, and centralized operational error handling (`400`, `401`, `403`, `404`, `409`, `500`).
- Dual independent Mongoose connections (`tholan_operational` and `janaswara_analytical`) with graceful shutdown.
- **Phase 2 Stage 1 Models (bound to `tholan_operational`):**
  - `NeedComponent` (`need_components`): Canonical taxonomy (`tuition_fee`, `hostel_living`, `stipend_allowance`, `academic_hardware`, `commute_transport`, `exam_coaching_fee`) enforcing valid `(measurementType, benefitType, canonicalUnit, period, annualMultiplier)` combinations and immutability of unit/period fields after creation.
  - `Scheme` (`schemes`): Stable scheme identity (`schemeCode`, bilingual `name`, `jurisdiction`, `department`, `category`) and `currentPublishedVersion` pointer.
  - `SchemeVersion` (`scheme_versions`): Immutable versioned rules (`{ schemeId, version }` unique index), positive integer-paise quantitative benefits (`>= 1`) or categorical states, recursive Zod/Mongoose-validated eligibility AST (max depth `10`), `YYYY-YYYY` academic year, `effectiveFrom`/`effectiveTo` range checks, and lifecycle state.
  - `SchemeSource` (`scheme_sources`): Traceable official evidence (`PENDING` / `VERIFIED` / `REJECTED`) with `attachedBy`, HTTPS URL and SHA-256 hash validation, `VERIFIED` immutability, and controlled supersession (`isSuperseded`, `supersedesSourceId`, `supersededBySourceId`).

## API Endpoints (`/api/v1`)
- `GET /api/v1/health` — Sanitized application, server, and dual-DB status.
- `GET /api/v1/need-components`, `GET /api/v1/need-components/:code` — Public reads.
- `POST /api/v1/need-components`, `PATCH /api/v1/need-components/:code` — `KB_CURATOR` or `ADMIN` (`401` anonymous, `403` wrong role).
- `GET /api/v1/schemes`, `GET /api/v1/schemes/:schemeId`, `GET /api/v1/schemes/:schemeId/versions`, `GET /api/v1/schemes/versions/:versionId`, `GET /api/v1/schemes/:schemeId/versions/:versionId/sources` — Public reads.
- `POST /api/v1/schemes`, `POST /api/v1/schemes/:schemeId/versions`, `PATCH /api/v1/schemes/versions/:versionId`, `POST /api/v1/schemes/versions/:versionId/submit`, `POST /api/v1/schemes/:schemeId/versions/:versionId/sources`, `POST /api/v1/schemes/sources/:sourceId/supersede` — `KB_CURATOR` or `ADMIN` (`401` anonymous, `403` wrong role).
- `PATCH /api/v1/schemes/sources/:sourceId/verify`, `POST /api/v1/schemes/versions/:versionId/return-to-draft`, `POST /api/v1/schemes/versions/:versionId/review-decision`, `POST /api/v1/schemes/versions/:versionId/publish`, `POST /api/v1/schemes/:schemeId/reconcile-pointer` — `KB_REVIEWER` or `ADMIN` (`401` anonymous, `403` wrong role / self-review / self-verification).

## Validation, Lifecycle & Immutability
- **Validation Rules:** Zod and Mongoose validate `.strict()` inputs, positive integer-paise monetary benefits (`>= 1` paise; zero-paise quantitative benefits disallowed), integer `IN` numeric operands, eligibility AST syntax and max nesting depth (`10`), exact parity between `requiredAttributeKeys` and AST-referenced attributes, `YYYY-YYYY` academic years, `effectiveTo > effectiveFrom`, `https://` source URLs, and 64-hex SHA-256 hashes.
- **Publication Lifecycle:** `DRAFT → UNDER_REVIEW → PUBLISHED`, with explicit `UNDER_REVIEW → DRAFT` (`return-to-draft`). Source verification status cannot be changed while `UNDER_REVIEW`. Publication requires at least one active (`isSuperseded: false`), `VERIFIED` `SchemeSource`, enforces `submittedBy !== publishedBy`, and updates `Scheme.currentPublishedVersion` atomically.
- **Immutability Enforcement:** Service guards plus Mongoose `pre('save')`, query-update/replace hooks (with conditional `DRAFT` / non-`PUBLISHED` filters), and explicit Mongoose 8 document & query delete hooks protect `PUBLISHED` versions, `UNDER_REVIEW` versions (outside controlled transitions), `VERIFIED`/`PUBLISHED`-linked `SchemeSource` records, and `NeedComponent` unit/period definitions.

## Known Limitations
- **Authentication Not Yet Implemented:** JWT RBAC middleware is deferred to a later phase; all privileged HTTP routes reject anonymous requests with `401 AUTHENTICATION_REQUIRED`. Test-only auth middleware injection in `createApp()` is strictly blocked outside `NODE_ENV=test`.
- **Database-Level Hook Bypass Risk:** Mongoose middleware does not intercept `Model.bulkWrite()` or raw MongoDB driver calls (`collection.*`), and local MongoDB runs with authorization disabled (`mongod.cfg`). Database-level RBAC users are required in production.
- **Standalone MongoDB Transactions & Crash Recovery:** On standalone `mongod` deployments (without a replica set), multi-document ACID transactions are unavailable. `publishVersion` checks every write and throws `PUBLICATION_POINTER_UPDATE_FAILED` if pointer advancement fails; `POST /api/v1/schemes/:schemeId/reconcile-pointer` provides idempotent recovery if a crash occurs between publishing `SchemeVersion` and advancing `Scheme.currentPublishedVersion`.
- **Scope Boundary:** Stage 2+ models (`CitizenProfile`, `CitizenNeedProfile`, `SchemeInteraction`, `ConsentRecord`, `AuditEvent`, evaluation snapshots, and JANASWARA models) and rule/LLM engines are not implemented yet.

## Testing Instructions
```powershell
cd backend
npm test
```
Runs `node --test ../tests/unit/backend.foundation.test.js ../tests/unit/stage1.knowledge_base.test.js` against real local MongoDB (`tholan_operational_stage1_test`), plus an injected session spy for the replica-set transaction branch.

## Structure
```text
backend/
├── package.json              # "type": "module"
└── src/
    ├── app.js                # Express app factory & middleware pipeline (blocks authMiddleware outside NODE_ENV=test)
    ├── server.js             # HTTP server bootstrap & graceful shutdown
    ├── config/               # env.js (Zod-validated environment config)
    ├── database/             # connections.js, operationalModels.js
    ├── middleware/           # validate.js, requirePrivilegedRole.js, rateLimiter.js, requestLogger.js, notFound.js, errorHandler.js
    ├── modules/
    │   ├── health/           # health.schema.js, health.controller.js, health.routes.js
    │   ├── needComponents/   # needComponent.{model,schema,service,controller,routes}.js
    │   └── schemes/          # scheme.{model,schema,service,controller,routes}.js, schemeVersion.model.js, schemeSource.model.js
    ├── routes/               # index.js (/api/v1 router)
    ├── services/             # health.service.js
    └── utils/                # asyncHandler.js, errors.js, logger.js
```
