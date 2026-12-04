# Technical Design

## 1. Confirmed Technology Stack

| Layer | Technology & Implementation Standard |
|---|---|
| **Frontend** | **React.js + Vite + Bootstrap** in plain JavaScript (ESM), code-split between Citizen UI and JANASWARA Policy Dashboard. |
| **Backend** | **Node.js + Express.js** in **plain JavaScript using ES Modules** (`"type": "module"`). No TypeScript. |
| **Database & ODM** | **MongoDB + Mongoose** across two isolated databases (`tholan_operational` and `janaswara_analytical`) with strict `$jsonSchema` validators. |
| **Validation & Contracts** | **Zod** for runtime validation of REST payloads, environment config, LLM structured JSON outputs, and rule ASTs; **JSDoc** for editor/reviewer type clarity. |
| **Authentication & Security** | **JWT** (`HttpOnly; Secure; SameSite=Lax` cookies) for RBAC roles (`CITIZEN`, `KB_CURATOR`, `POLICY_REVIEWER`, `ADMIN`), separate ephemeral session tokens for anonymous citizens, `helmet`, `cors`, `express-rate-limit`, and `express-mongo-sanitize`. |
| **AI Integration** | **LLM APIs with structured JSON outputs** (validated post-call with Zod), paired with pre-LLM PII masking. |
| **Core Symbolic Engines** | **Pure JavaScript (ESM)** deterministic rule engine, scheme interaction resolver, and residual-need diagnostic engine. |
| **Analytics / ML** | **MongoDB Aggregation Pipelines + plain JS batch worker**. Python is omitted unless a future phase shows measurable need (e.g., unsupervised clustering or local Tamil ASR). |
| **Testing** | Node.js built-in test runner (`node --test` / `node:assert/strict`) for unit and synthetic scenario tests. |

---

## 2. Core Data Contracts (`ai_engine/contracts/`, Zod + JSDoc)

All core structures are defined as immutable Zod schemas and JSDoc `@typedef` blocks:

### `NeedComponent`
Represents a single decomposed citizen need:
- `componentType`: `'tuition_fee' | 'hostel_living' | 'stipend_allowance' | 'academic_hardware' | 'commute_transport' | 'exam_coaching_fee'`
- `unit`: `'INR_PER_YEAR' | 'INR_PER_MONTH' | 'ONE_TIME_INR' | 'DEVICE_COUNT'`
- `requestedMagnitude`: non-negative integer (monetary values normalised to integer INR/paise—never floating point) or categorical item descriptor
- `urgency`: `'low' | 'medium' | 'high' | 'critical'`
- `conditions`: contextual constraints (e.g., `['government_college', 'hosteller']`)

### `CitizenAttribute` (Epistemic Provenance)
Every attribute used in eligibility evaluation carries an explicit provenance tag:
- `confirmed`: Verified via user confirmation or official document status.
- `citizen_reported`: Stated by the citizen in conversation.
- `inferred`: Suggested by NLU (coerced to `UNKNOWN` by the deterministic rule engine until confirmed).
- `unknown`: Not yet provided.

### `ResidualNeedResult`
Tracks **nominal coverage** separately from **actual access status**:
- `requiredNeedInr`: normalised integer demand (or categorical requirement state)
- `validEffectiveCoverageInr`: non-overlapping coverage after interaction resolution
- `residualNeedInr`: $\max(0, \text{requiredNeedInr} - \text{validEffectiveCoverageInr})$ or explicit categorical state (`COVERED`, `PARTIALLY_COVERED`, `UNCOVERED`, `BLOCKED_ACCESS`, `UNKNOWN_ELIGIBILITY`)
- `nominalVsActual`: tracks missing documents, application status, and unverified attributes without invented friction percentages
- `diagnosticGaps`: multi-label array from `['COVERAGE_GAP', 'EXCLUSION_GAP', 'ADEQUACY_GAP', 'ACCESS_FRICTION_GAP']`
- `kbScopeExamined`: exact scheme versions and KB snapshot identifier evaluated

---

## 3. Deterministic JS Engine Guardrails

Because the engines are written in plain JavaScript without compile-time types:
1. **Integer Monetary Arithmetic:** Normalise all monetary amounts to integer INR (or integer paise) using explicit unit multipliers (`INR_PER_MONTH * 12`) before comparison or subtraction; reject unknown units with a hard error.
2. **Kleene 3-Valued Logic ($K_3$):** Use frozen enum constants (`ELIGIBLE`, `INELIGIBLE`, `UNKNOWN`), strict equality (`===`), and explicit type guards before numeric comparisons so `null`, `undefined`, or `NaN` never coerce silently into `INELIGIBLE`.
3. **Epistemic Coercion:** Strip/coerce any `CitizenAttribute` with `provenance === 'inferred'` to `UNKNOWN` before entering the rule AST evaluator, and capture missing attribute keys to drive follow-up questions.
4. **Bounded Combinatorial Resolution:** Filter to `ELIGIBLE` schemes first, partition by connected `NeedComponent` + `stackingGroup` graphs, and resolve `mutually_exclusive_with`, `stacking_group` caps, `purpose_restriction`, and `academic_year_validity` without double-counting.

---

## 4. MongoDB + Mongoose Data Architecture

> See [Phase 2 Database Schema](PHASE_2_DATABASE_SCHEMA.md) for the authoritative Phase 2 collection specifications, integer-paise monetary rules, immutable `SchemeVersion` lifecycle, ER diagram, and 5-stage implementation sequence.

Two logically/physically separated MongoDB databases are accessed through dedicated Mongoose connections (`backend/src/database/connections.js`), every document carrying `schemaVersion` and strict `$jsonSchema` validation:

### Operational Database (`tholan_operational`)
1. `citizen_profiles`: Minimal profile, preferred language (`ta`/`en`), provenance-tagged attribute map, sparse `authUserId`, TTL `expiresAt` for anonymous sessions.
2. `conversations` & `conversation_turns`: Turns stored in `conversation_turns` indexed by unique `(conversationId, turnNumber)` to avoid MongoDB's 16MB document growth limit.
3. `government_schemes`: Versioned immutable scheme definitions (`schemeCode`, `version`, `goReference`, `officialUrl`, `verifiedAt`, `academicYear`, `benefitRules[]`, `requiredDocuments[]`), unique index `(schemeCode, version)`.
4. `eligibility_rules`: Declarative JSON ASTs (`ruleAst`) linked to `(schemeCode, schemeVersion, ruleVersion)`.
5. `scheme_interactions`: Declarative `MUTUAL_EXCLUSION`, `STACKING_CAP`, `PRECEDENCE`, and `PREREQUISITE` rules indexed by `schemeCodes` and `stackingGroup`.
6. `residual_need_results`: Write-once immutable evaluation snapshots storing 3-valued verdicts, predicate traces, resolved interactions, component residuals, and diagnostic gaps.
7. `consent_records`: **Append-only ledger** tracking independent `THOLAN_ASSISTANCE` and `JANASWARA_ANALYTICS` consent events (`(subjectKey, consentType, recordedAt: -1)`).

### Isolated Analytical Database (`janaswara_analytical`)
8. `analytical_records`: Zero PII (`profileId`, `conversationId`, names, phone numbers, raw chat strictly forbidden). Uses a fresh random `pseudoRecordId` per consented submission, coarsened demographics (`district`, `educationLevel`, `incomeBracket`, `socialCategoryGroup`), bracketed need/residual summaries, diagnostic gaps, and `kbSnapshotVersion`.
9. `policy_proposals`: Versioned evidence briefs (`NEW_SCHEME`, `SCHEME_REVISION`, `IMPLEMENTATION_IMPROVEMENT`) referencing only $k$-anonymised aggregates ($k \ge 10$), AI-drafted narrative flagged as non-authoritative, strict `reviewStatus` workflow (`DRAFT` -> `PENDING_REVIEW` -> `APPROVED`/`REJECTED`), and append-only `reviewAudit[]`.

---

## 5. Security, Privacy & Express Middleware Baseline

- **Pre-LLM PII Masking:** Regex/pattern redaction strips phone numbers, Aadhaar-like 12-digit numbers, and emails before external LLM calls.
- **Consent 2 Enforcement Gate:** The `anonymisationGateway` service verifies the latest `JANASWARA_ANALYTICS` entry in `consent_records` equals `granted: true` server-side before emitting any document to `janaswara_analytical`.
- **Express Hardening:** Mandatory `helmet`, restricted `cors`, tiered `express-rate-limit`, `express.json({ limit: '64kb' })`, `express-mongo-sanitize`, Zod unknown-key stripping on all routes, and centralized async error handling.
