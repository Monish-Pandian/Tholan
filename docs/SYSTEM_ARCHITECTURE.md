# System Architecture

THOLAN employs a **Hybrid Neuro-Symbolic Architecture** implemented in **plain JavaScript (ES Modules)** on **Node.js + Express.js**, **React.js + Bootstrap**, and **MongoDB + Mongoose** with **Zod** runtime validation. It strictly separates conversational language understanding from deterministic policy reasoning and privacy-preserving collective analytics.

## High-Level Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend (React.js + Bootstrap)"]
        UI1[Citizen Chat & Voice Interface<br/>Tamil / English]
        UI2[JANASWARA Policy Dashboard]
    end

    subgraph API["Backend Gateway (Node.js + Express.js, ESM)"]
        MW[Security Middleware<br/>Helmet, Rate Limit, JWT/Session, Zod, PII Mask]
        GW[Modular REST API & SSE Stream]
        CM[Dual Consent Manager<br/>Consent 1: Assistance | Consent 2: Analytics]
    end

    subgraph NeuroSymbolic["THOLAN Core (ai_engine/ — Plain JS ESM)"]
        NLU[Neural NLU<br/>LLM Structured Outputs + Zod Validation]
        DM[Dialogue Manager<br/>Follow-up Questions]
        RE[Deterministic Rule Engine<br/>3-Valued Logic: ELIGIBLE / INELIGIBLE / UNKNOWN]
        IR[Scheme Interaction Resolver<br/>Exclusions, Stacking, Caps]
        RN[Residual-Need & Gap Engine<br/>Integer Math & 4-Gap Classifier]
        EXP[Grounded Explanation Generator]
    end

    subgraph OpsDB["Operational MongoDB (tholan_operational via Mongoose)"]
        OP[(Profiles, Turns, Consent Ledger,<br/>Residual-Need Snapshots)]
        SCH[(Verified Scheme KB & Rule ASTs<br/>GO Refs, Versions & URLs)]
    end

    subgraph Analytics["JANASWARA Engine (janaswara/ — Isolated Worker)"]
        ANON[Minimisation & Pseudonymisation Gateway]
        ADB[(Isolated Analytical MongoDB<br/>janaswara_analytical)]
        AGG[MongoDB Aggregation + JS Worker<br/>k-Anonymity Suppression]
        POL[Evidence-Backed Proposal Generator]
    end

    UI1 <-->|REST / SSE| MW --> GW --> CM
    CM --> NLU --> DM --> RE
    RE <--> SCH
    RE --> IR --> RN --> EXP --> GW
    RN --> OP
    RN -->|Only if Consent 2 = Granted| ANON
    ANON --> ADB --> AGG --> POL --> UI2
    UI2 -.->|Human Expert Review| SCH
```

## Proposed Repository & Folder Structure

The codebase uses **plain JavaScript (ES Modules, `"type": "module"`)** across backend, engines, analytics, and frontend, paired with **JSDoc** annotations, **Zod** runtime schemas, and **MongoDB `$jsonSchema` + Mongoose** models.

```text
Tholan/
├── backend/                          # Express.js REST API & orchestration (ESM JS)
│   ├── package.json                  # "type": "module", express, mongoose, zod, helmet, cors, express-rate-limit
│   └── src/
│       ├── app.js                    # Express app factory, security middleware, central error handler
│       ├── server.js                 # HTTP bootstrap & graceful shutdown
│       ├── config/
│       │   └── env.js                # Zod-validated environment configuration
│       ├── database/
│       │   └── connections.js        # Independent Mongoose connections (operational vs analytical)
│       ├── middleware/
│       │   ├── validate.js           # Zod request body/params/query validation
│       │   ├── rateLimiter.js        # express-rate-limit middleware
│       │   ├── requestLogger.js      # Structured HTTP request logging
│       │   ├── notFound.js           # 404 handler
│       │   └── errorHandler.js       # Centralized operational & JSON error handler
│       ├── modules/
│       │   └── health/               # Phase 1 health schema, controller & router (GET /api/v1/health)
│       ├── routes/
│       │   └── index.js              # /api/v1 route aggregation
│       ├── services/
│       │   └── health.service.js     # Sanitized application & dual-DB health status builder
│       └── utils/
│           ├── asyncHandler.js       # Express async rejection wrapper
│           ├── errors.js             # Structured domain & HTTP error classes
│           └── logger.js             # Structured JSON logger with credential redaction
│
├── ai_engine/                        # Pure, I/O-free JS ES modules (Planned Phase 2+)
│   ├── contracts/                    # Zod schemas & JSDoc typedefs (NeedComponent, CitizenAttribute, etc.)
│   ├── need_extraction/              # LLM structured prompt templates, Zod post-validation, provenance guard
│   ├── eligibility_engine/           # 3-valued Kleene AST evaluator (ELIGIBLE / INELIGIBLE / UNKNOWN)
│   ├── scheme_matching/              # Interaction resolver (exclusions, stacking groups, annual caps)
│   └── residual_need_engine/         # Integer INR/paise math, categorical states & 4-gap classifier
│
├── janaswara/                        # Isolated collective intelligence & batch worker (Planned Phase 5)
│   ├── aggregation/                  # MongoDB aggregation pipelines + k-anonymity suppression (k >= 10)
│   ├── gap_analysis/                 # Cross-citizen unmet need & diagnostic gap clustering
│   └── policy_recommendation/        # Traceable policy proposal synthesis (always PENDING_REVIEW)
│
├── knowledge_base/
│   ├── schemas/                      # Canonical Zod & JSON schemas for schemes, ASTs, interactions
│   └── tamil_nadu/                   # Verified TN student-welfare scheme JSON definitions & GO metadata
│
├── frontend/                         # React.js + Vite + Bootstrap SPA (ESM JS)
│   ├── package.json
│   ├── vite.config.js                # Vite config & /api proxy to Express backend
│   ├── index.html
│   └── src/
│       ├── main.jsx                  # Bootstrap CSS + React root entry point
│       ├── App.jsx                   # Root application shell
│       ├── assets/                   # Global styles & static assets
│       ├── components/               # HealthStatusCard & future shared UI primitives
│       ├── hooks/                    # Custom hooks (useHealthStatus)
│       ├── pages/                    # LandingPage (and future CitizenAssistant / JanaswaraDashboard)
│       └── services/                 # REST API client (apiClient, healthService)
│
├── tests/                            # Node built-in test runner (`node --test`) + synthetic benchmarks
│   ├── unit/                         # Deterministic unit & foundation tests
│   └── scenarios/                    # Synthetic Tamil Nadu student-welfare benchmark scenarios
│
└── docs/                             # Architecture, technical design, privacy & research specifications
```

## Architectural Principles

1. **Neuro-Symbolic Separation:** External LLMs handle bilingual (`ta`/`en`/Tanglish) need extraction and grounded explanation rendering; pure, deterministic JavaScript ES modules execute all eligibility rules, benefit caps, exclusions, and residual-need calculations.
2. **Runtime Contract Discipline (Plain JS + Zod + JSDoc):** Because the codebase uses plain JavaScript rather than TypeScript, every API boundary, LLM structured response, scheme rule AST, and engine I/O object is validated at runtime with **Zod** and documented with **JSDoc** typedefs.
3. **Database & Credential Isolation:** `tholan_operational` and `janaswara_analytical` reside in separate MongoDB databases accessed via separate Mongoose connections and least-privilege DB users (`janaswara_worker` has zero access to `tholan_operational`).
4. **Non-Blocking Analytics Execution:** JANASWARA aggregations and $k$-anonymity suppression execute via MongoDB aggregation pipelines inside an isolated Node.js worker process (`janaswara/worker.js`), never inside citizen-facing Express request threads.
5. **Auditability:** Every eligibility verdict and policy proposal traces back to exact rule predicates, immutable scheme KB versions, and $k$-anonymised aggregate bucket IDs.

For the complete approved MongoDB/Mongoose schema architecture, collection boundaries, and Phase 2 staging plan, see [Phase 2 Database Schema](PHASE_2_DATABASE_SCHEMA.md).
