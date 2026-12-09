# Phase 2 Database Schema Architecture (`tholan_operational` & `janaswara_analytical`)

> [!NOTE]
> **Document Status:** Approved Architecture Specification *(Planned — Not Yet Implemented)*  
> This document archives the approved Phase 2 MongoDB + Mongoose + Zod database architecture for **THOLAN** and **JANASWARA**. No Mongoose models, database collections, or application logic have been created under this specification yet. All JavaScript examples below are **illustrative only** and do **not** represent verified government scheme data.

---

## 1. Confirmed Architectural Decisions

| Decision | Approved Approach |
|---|---|
| Database | MongoDB |
| Backend | Node.js + Express.js |
| Language | Plain JavaScript, ES Modules (`"type": "module"`) |
| ODM | Mongoose |
| Runtime Validation | Zod |
| Scheme Versioning | Immutable published versions |
| Citizen Data | Separate `CitizenProfile` and `CitizenNeedProfile` |
| JANASWARA | Separate analytical database |
| Operational Database | `tholan_operational` |
| Analytical Database | `janaswara_analytical` |

> [!IMPORTANT]
> **TypeScript is not approved.** All models, schemas, validation layers, and services must be implemented strictly in **plain JavaScript (ES Modules)** with JSDoc annotations and **Zod** runtime validation.

---

## 2. Operational Database Domains (`tholan_operational`)

The operational database stores active citizen assistance records, verified scheme definitions, interaction rules, evaluation snapshots, and governance ledgers.

### Collection vs. Embedded Document Boundaries

| Domain | Independent Collections | Embedded Subdocuments (Inside Parent Collection) |
|---|---|---|
| **Citizen Domain** | `CitizenProfile`, `CitizenNeedProfile`, `Conversation`, `ConversationTurn` | Provenance-tagged attribute entries inside `CitizenProfile`; decomposed need line-items inside `CitizenNeedProfile` (bounded arrays) |
| **Scheme Knowledge Domain** | `NeedComponent`, `Scheme`, `SchemeVersion`, `SchemeSource` | Bilingual metadata, benefit line-items, eligibility rule ASTs, and required-document checklists inside `SchemeVersion` |
| **Rules Domain** | `SchemeInteraction` | Rule constraint parameters (mutual exclusion pairs, stacking cap groups, precedence order) inside `SchemeInteraction` |
| **Evaluation Domain** | `ResidualNeedSnapshot`, `GapAssessment` | Per-scheme 3-valued verdict trace and per-component coverage breakdown inside `ResidualNeedSnapshot`; gap evidence details inside `GapAssessment` |
| **Governance Domain** | `ConsentRecord`, `AuditEvent` | Change metadata / actor context inside `AuditEvent` |

> **Why `ConversationTurn` is an independent collection:** Storing chat turns as an unbounded array inside `Conversation` risks hitting MongoDB's 16 MB BSON document limit and causes growing document re-allocations. Keeping `ConversationTurn` in its own collection indexed by `{ conversationId: 1, turnNumber: 1 }` avoids unbounded growth while preserving turn order.

---

## 3. Operational Schema Specifications

### Monetary Precision & Component Taxonomy Rules

- **Integer Paise Standard:** All monetary fields across all collections **must** store integer **paise** (`100 paise = ₹1 INR`, e.g., ₹18,000 = `1800000` paise). Floating-point rupee amounts are strictly forbidden.
- **Canonical Need Component Codes:**
  - `tuition_fee`
  - `hostel_living`
  - `stipend_allowance`
  - `academic_hardware`
  - `commute_transport`
  - `exam_coaching_fee`

---

### 3.1 `NeedComponent` (Independent Collection: `need_components`)

Canonical taxonomy defining valid citizen need categories, measurement units, and normalisation rules.

- **Key Fields & Types:**
  - `code` (`String`, required, unique, enum: `['tuition_fee', 'hostel_living', 'stipend_allowance', 'academic_hardware', 'commute_transport', 'exam_coaching_fee']`)
  - `label` (`{ en: String, ta: String }`, required)
  - `measurementType` (`String`, required, enum: `['QUANTITATIVE_MONETARY', 'CATEGORICAL_ITEM']`)
  - `canonicalUnit` (`String`, required, enum: `['PAISE_PER_YEAR', 'PAISE_PER_MONTH', 'ONE_TIME_PAISE', 'DEVICE_COUNT']`)
  - `annualMultiplier` (`Number`, integer >= 1, required for periodic units, e.g., `12` for monthly, `1` for annual)
  - `isActive` (`Boolean`, default `true`)
  - `schemaVersion` (`Number`, integer >= 1, default `1`)
- **Indexes:** Unique `{ code: 1 }`.
- **Illustrative Example (Plain JS ESM):**

```js
// Illustrative example — NOT verified production configuration
export const exampleNeedComponent = {
  code: 'hostel_living',
  label: {
    en: 'Hostel & Living Expenses',
    ta: 'விடுதி மற்றும் வாழ்க்கைச் செலவுகள்'
  },
  measurementType: 'QUANTITATIVE_MONETARY',
  canonicalUnit: 'PAISE_PER_YEAR',
  annualMultiplier: 1,
  isActive: true,
  schemaVersion: 1
};
```

---

### 3.2 `CitizenProfile` (Independent Collection: `citizen_profiles`)

> For the detailed Stage 2 field-by-field privacy analysis, provenance envelope, conflict resolution, and index specification, see [Phase 2 Stage 2 Citizen Schema](PHASE_2_STAGE_2_CITIZEN_SCHEMA.md).

Stores citizen demographic/eligibility attributes separately from specific need requests, enforcing epistemic provenance on every attribute.

- **Key Fields & Types:**
  - `subjectKey` (`String`, required, unique — internal pseudonymous or account-linked key)
  - `preferredLanguage` (`String`, required, enum: `['ta', 'en']`, default `'en'`)
  - `isAnonymousSession` (`Boolean`, required, default `true`)
  - `attributes` (`Map` / embedded object of attribute keys -> `{ value: Mixed, provenance: enum['confirmed', 'citizen_reported', 'inferred', 'unknown'], sourceTurnId: ObjectId | null, updatedAt: Date }`)
  - `expiresAt` (`Date | null` — TTL expiration for ephemeral unauthenticated sessions)
  - `schemaVersion` (`Number`, default `1`)
- **Validation Expectations:** Zod validates `provenance` enum strictly and prevents storing raw Aadhaar/bank credentials in attribute maps.
- **Indexes:** Unique `{ subjectKey: 1 }`, TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`, partial filter when `isAnonymousSession: true`).
- **Illustrative Example:**

```js
// Illustrative example — NOT real citizen data
export const exampleCitizenProfile = {
  subjectKey: 'subj_anon_98f2c1',
  preferredLanguage: 'ta',
  isAnonymousSession: true,
  attributes: {
    district: { value: 'Madurai', provenance: 'citizen_reported', sourceTurnId: null, updatedAt: new Date() },
    annualFamilyIncomePaise: { value: 12000000, provenance: 'citizen_reported', sourceTurnId: null, updatedAt: new Date() },
    hasIncomeCertificate: { value: false, provenance: 'confirmed', sourceTurnId: null, updatedAt: new Date() },
    firstGenGraduate: { value: true, provenance: 'inferred', sourceTurnId: null, updatedAt: new Date() }
  },
  expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  schemaVersion: 1
};
```

---

### 3.3 `CitizenNeedProfile` (Independent Collection: `citizen_need_profiles`)

Captures a citizen's structured, multi-component welfare request independently of their reusable demographic profile (`CitizenProfile`), enabling multiple need assessments over time.

- **Key Fields & Types:**
  - `citizenProfileId` (`ObjectId`, ref `'CitizenProfile'`, required, indexed)
  - `conversationId` (`ObjectId`, ref `'Conversation'`, nullable)
  - `academicYear` (`String`, required, e.g., `'2026-2027'`)
  - `status` (`String`, required, enum: `['COLLECTING', 'READY_FOR_EVALUATION', 'EVALUATED', 'ARCHIVED']`)
  - `needItems` (embedded array, min 1 item):
    - `componentCode` (`String`, ref/enum matching `NeedComponent.code`, required)
    - `inputUnit` (`String`, enum: `['PAISE_PER_YEAR', 'PAISE_PER_MONTH', 'ONE_TIME_PAISE', 'DEVICE_COUNT']`)
    - `requestedMagnitude` (`Number`, integer >= 0)
    - `normalisedAnnualPaise` (`Number | null`, integer >= 0 for monetary items; `null` for categorical)
    - `categoricalRequest` (`String | null`, e.g., `'laptop'` for `academic_hardware`)
    - `urgency` (`String`, enum: `['low', 'medium', 'high', 'critical']`)
    - `conditions` (`[String]`, e.g., `['government_college', 'hosteller']`)
  - `schemaVersion` (`Number`, default `1`)
- **Indexes:** `{ citizenProfileId: 1, createdAt: -1 }`, `{ status: 1 }`.
- **Illustrative Example:**

```js
// Illustrative example — NOT real citizen data
export const exampleCitizenNeedProfile = {
  citizenProfileId: '675000000000000000000101',
  conversationId: '675000000000000000000102',
  academicYear: '2026-2027',
  status: 'READY_FOR_EVALUATION',
  needItems: [
    {
      componentCode: 'tuition_fee',
      inputUnit: 'PAISE_PER_YEAR',
      requestedMagnitude: 1800000,
      normalisedAnnualPaise: 1800000,
      categoricalRequest: null,
      urgency: 'high',
      conditions: ['government_college']
    },
    {
      componentCode: 'academic_hardware',
      inputUnit: 'DEVICE_COUNT',
      requestedMagnitude: 1,
      normalisedAnnualPaise: null,
      categoricalRequest: 'laptop',
      urgency: 'medium',
      conditions: ['undergraduate_stem']
    }
  ],
  schemaVersion: 1
};
```

> **Citizen Conversation Collections:** `Conversation` (`citizenProfileId`, `language`, `status`, `schemaVersion`) and `ConversationTurn` (`conversationId`, `turnNumber`, `role: 'citizen' | 'assistant'`, `redactedText`, `extractedNeedSummary`, `createdAt`) support multi-turn bilingual dialogue without bloating `CitizenProfile` or `CitizenNeedProfile`.

---

### 3.4 `Scheme` (Independent Collection: `schemes`)

Master identity record for a government welfare scheme. Holds stable identity metadata and a pointer to the active published version; all mutable rule/benefit details live in immutable `SchemeVersion` documents.

- **Key Fields & Types:**
  - `schemeCode` (`String`, required, unique, uppercase slug, e.g., `'TN_EXAMPLE_SCHOLARSHIP'`)
  - `title` (`{ en: String, ta: String }`, required)
  - `jurisdiction` (`String`, required, enum: `['STATE_TAMIL_NADU', 'CENTRAL_INDIA', 'JOINT']`)
  - `department` (`String`, required)
  - `currentPublishedVersion` (`Number | null`, integer >= 1 — **pointer only** to the latest `PUBLISHED` `SchemeVersion.version`)
  - `currentPublishedVersionId` (`ObjectId | null`, ref `'SchemeVersion'`)
  - `isActive` (`Boolean`, default `true`)
  - `schemaVersion` (`Number`, default `1`)
- **Indexes:** Unique `{ schemeCode: 1 }`, `{ jurisdiction: 1, isActive: 1 }`.
- **Illustrative Example:**

```js
// Illustrative example — NOT verified government scheme data
export const exampleScheme = {
  schemeCode: 'TN_ILLUSTRATIVE_STUDENT_GRANT',
  title: {
    en: 'Illustrative Student Tuition & Hostel Grant',
    ta: 'மாணவர் கல்வி மற்றும் விடுதி உதவித் திட்டம் (மாதிரி)'
  },
  jurisdiction: 'STATE_TAMIL_NADU',
  department: 'Department of Higher Education (Illustrative)',
  currentPublishedVersion: 2,
  currentPublishedVersionId: '675000000000000000000202',
  isActive: true,
  schemaVersion: 1
};
```

---

### 3.5 `SchemeVersion` (Independent Collection: `scheme_versions`)

Immutable snapshot of a scheme's verified eligibility rules, benefits, component mappings, documents, and official provenance for a specific version number.

- **Key Fields & Types:**
  - `schemeId` (`ObjectId`, ref `'Scheme'`, required)
  - `schemeCode` (`String`, required)
  - `version` (`Number`, integer >= 1, required)
  - `lifecycleStatus` (`String`, required, enum: `['DRAFT', 'UNDER_REVIEW', 'PUBLISHED']`, default `'DRAFT'`)
  - `academicYearValidity` (`[String]`, required when `PUBLISHED`, e.g., `['2026-2027']`)
  - `sourceIds` (`[ObjectId]`, ref `'SchemeSource'`, min 1 required before transitioning to `PUBLISHED`)
  - `eligibilityRuleAst` (`Object`, required — declarative JSON AST validated by Zod for 3-valued evaluation)
  - `requiredAttributeKeys` (`[String]`, required)
  - `benefits` (embedded array):
    - `componentCode` (`String`, enum matching `NeedComponent.code`)
    - `benefitKind` (`String`, enum: `['QUANTITATIVE_PAISE', 'CATEGORICAL_STATE']`)
    - `maxAnnualAmountPaise` (`Number | null`, integer >= 0)
    - `categoricalOutcome` (`String | null`, enum: `['COVERED', 'PARTIALLY_COVERED', null]`)
    - `purposeRestriction` (`String`, required)
  - `requiredDocuments` (`[{ code: String, labelEn: String, labelTa: String, mandatory: Boolean }]`)
  - `publishedAt` (`Date | null`)
  - `publishedBy` (`String | null`)
  - `schemaVersion` (`Number`, default `1`)
- **Indexes:** Unique compound `{ schemeId: 1, version: 1 }`, `{ schemeCode: 1, lifecycleStatus: 1 }`.
- **Illustrative Example:**

```js
// Illustrative example — NOT verified government scheme data
export const exampleSchemeVersion = {
  schemeId: '675000000000000000000201',
  schemeCode: 'TN_ILLUSTRATIVE_STUDENT_GRANT',
  version: 2,
  lifecycleStatus: 'PUBLISHED',
  academicYearValidity: ['2026-2027'],
  sourceIds: ['675000000000000000000301'],
  eligibilityRuleAst: {
    op: 'AND',
    args: [
      { op: 'LTE', attr: 'annualFamilyIncomePaise', value: 25000000 },
      { op: 'EQ', attr: 'collegeType', value: 'government' }
    ]
  },
  requiredAttributeKeys: ['annualFamilyIncomePaise', 'collegeType'],
  benefits: [
    {
      componentCode: 'tuition_fee',
      benefitKind: 'QUANTITATIVE_PAISE',
      maxAnnualAmountPaise: 1500000,
      categoricalOutcome: null,
      purposeRestriction: 'academic_tuition_only'
    }
  ],
  requiredDocuments: [
    { code: 'income_certificate', labelEn: 'Income Certificate', labelTa: 'வருமானச் சான்றிதழ்', mandatory: true }
  ],
  publishedAt: new Date('2026-10-01T00:00:00Z'),
  publishedBy: 'curator_admin_01',
  schemaVersion: 1
};
```

---

### 3.6 `SchemeSource` (Independent Collection: `scheme_sources`)

Traceable official source evidence backing every `SchemeVersion` (Government Orders, official portal URLs, verification timestamps).

- **Key Fields & Types:**
  - `schemeId` (`ObjectId`, ref `'Scheme'`, required)
  - `sourceType` (`String`, required, enum: `['GOVERNMENT_ORDER', 'OFFICIAL_PORTAL', 'DEPARTMENT_CIRCULAR', 'GAZETTE_NOTIFICATION']`)
  - `referenceNumber` (`String`, required, e.g., `'G.O.(Ms).No.XX (Illustrative)'`)
  - `officialUrl` (`String`, required, validated HTTPS URL)
  - `issuingAuthority` (`String`, required)
  - `issuedDate` (`Date | null`)
  - `verifiedAt` (`Date`, required)
  - `verifiedBy` (`String`, required)
  - `checksumOrArchiveNote` (`String | null`)
  - `schemaVersion` (`Number`, default `1`)
- **Indexes:** `{ schemeId: 1, verifiedAt: -1 }`, `{ referenceNumber: 1 }`.
- **Illustrative Example:**

```js
// Illustrative example — NOT verified government GO data
export const exampleSchemeSource = {
  schemeId: '675000000000000000000201',
  sourceType: 'GOVERNMENT_ORDER',
  referenceNumber: 'G.O.(Ms).No.000-ILLUSTRATIVE-2026',
  officialUrl: 'https://www.tn.gov.in/illustrative-placeholder',
  issuingAuthority: 'Higher Education Department (Illustrative)',
  issuedDate: new Date('2026-06-15T00:00:00Z'),
  verifiedAt: new Date('2026-09-20T10:00:00Z'),
  verifiedBy: 'kb_curator_01',
  checksumOrArchiveNote: 'Illustrative placeholder record',
  schemaVersion: 1
};
```

---

### 3.7 `SchemeInteraction` (Independent Collection: `scheme_interactions`)

Declarative interaction rules governing how specific `SchemeVersion` records combine, exclude one another, or share annual caps.

- **Key Fields & Types:**
  - `interactionCode` (`String`, required, unique)
  - `interactionType` (`String`, required, enum: `['MUTUAL_EXCLUSION', 'STACKING_CAP', 'PRECEDENCE', 'PREREQUISITE']`)
  - `schemeVersionIds` (`[ObjectId]`, ref `'SchemeVersion'`, min 2 required)
  - `targetComponentCodes` (`[String]`, enum matching `NeedComponent.code`)
  - `sharedAnnualCapPaise` (`Number | null`, integer >= 0 — required when `interactionType === 'STACKING_CAP'`)
  - `precedenceOrderVersionIds` (`[ObjectId]`, ref `'SchemeVersion'`)
  - `sourceId` (`ObjectId`, ref `'SchemeSource'`, required — traceable evidence for the interaction rule)
  - `isActive` (`Boolean`, default `true`)
  - `schemaVersion` (`Number`, default `1`)
- **Indexes:** Unique `{ interactionCode: 1 }`, `{ schemeVersionIds: 1, isActive: 1 }`.
- **Illustrative Example:**

```js
// Illustrative example — NOT verified government rule data
export const exampleSchemeInteraction = {
  interactionCode: 'INTERACT_ILLUSTRATIVE_TUITION_CAP',
  interactionType: 'STACKING_CAP',
  schemeVersionIds: ['675000000000000000000202', '675000000000000000000205'],
  targetComponentCodes: ['tuition_fee'],
  sharedAnnualCapPaise: 2000000,
  precedenceOrderVersionIds: ['675000000000000000000202', '675000000000000000000205'],
  sourceId: '675000000000000000000301',
  isActive: true,
  schemaVersion: 1
};
```

---

### 3.8 `ResidualNeedSnapshot` (Independent Collection: `residual_need_snapshots`)

Write-once immutable record of an evaluation run linking a `CitizenNeedProfile`, the exact `SchemeVersion` and `SchemeInteraction` snapshots examined, deterministic 3-valued verdicts, and component-level residual need.

- **Key Fields & Types:**
  - `citizenProfileId` (`ObjectId`, ref `'CitizenProfile'`, required)
  - `citizenNeedProfileId` (`ObjectId`, ref `'CitizenNeedProfile'`, required)
  - `kbScopeExamined` (`[{ schemeId: ObjectId, schemeVersionId: ObjectId, schemeCode: String, version: Number }]`, required)
  - `interactionIdsApplied` (`[ObjectId]`, ref `'SchemeInteraction'`)
  - `schemeVerdicts` (embedded array):
    - `schemeVersionId` (`ObjectId`, ref `'SchemeVersion'`)
    - `verdict` (`String`, enum: `['ELIGIBLE', 'INELIGIBLE', 'UNKNOWN']`)
    - `satisfiedPredicates` (`[String]`)
    - `failedPredicates` (`[String]`)
    - `missingAttributes` (`[String]`)
    - `missingDocuments` (`[String]`)
  - `componentBreakdowns` (embedded array):
    - `componentCode` (`String`, enum matching `NeedComponent.code`)
    - `requiredAnnualPaise` (`Number | null`, integer >= 0)
    - `validEffectiveCoveragePaise` (`Number | null`, integer >= 0)
    - `residualNeedPaise` (`Number | null`, integer >= 0)
    - `categoricalCoverageState` (`String | null`, enum: `['COVERED', 'PARTIALLY_COVERED', 'UNCOVERED', 'BLOCKED_ACCESS', 'UNKNOWN_ELIGIBILITY', null]`)
    - `accessStatus` (`String`, enum: `['ACCESSIBLE', 'BLOCKED_MISSING_DOCS', 'UNVERIFIED_ATTRIBUTES', 'NO_PROVISION']`)
  - `computedAt` (`Date`, required)
  - `schemaVersion` (`Number`, default `1`)
- **Indexes:** `{ citizenNeedProfileId: 1, computedAt: -1 }`, `{ citizenProfileId: 1, computedAt: -1 }`.
- **Illustrative Example:**

```js
// Illustrative example — NOT real evaluation output
export const exampleResidualNeedSnapshot = {
  citizenProfileId: '675000000000000000000101',
  citizenNeedProfileId: '675000000000000000000150',
  kbScopeExamined: [
    {
      schemeId: '675000000000000000000201',
      schemeVersionId: '675000000000000000000202',
      schemeCode: 'TN_ILLUSTRATIVE_STUDENT_GRANT',
      version: 2
    }
  ],
  interactionIdsApplied: ['675000000000000000000401'],
  schemeVerdicts: [
    {
      schemeVersionId: '675000000000000000000202',
      verdict: 'ELIGIBLE',
      satisfiedPredicates: ['annualFamilyIncomePaise <= 25000000', 'collegeType == government'],
      failedPredicates: [],
      missingAttributes: [],
      missingDocuments: ['income_certificate']
    }
  ],
  componentBreakdowns: [
    {
      componentCode: 'tuition_fee',
      requiredAnnualPaise: 1800000,
      validEffectiveCoveragePaise: 1500000,
      residualNeedPaise: 300000,
      categoricalCoverageState: null,
      accessStatus: 'BLOCKED_MISSING_DOCS'
    }
  ],
  computedAt: new Date(),
  schemaVersion: 1
};
```

---

### 3.9 `GapAssessment` (Independent Collection: `gap_assessments`)

Formal multi-label diagnostic classification derived deterministically from a `ResidualNeedSnapshot`.

- **Key Fields & Types:**
  - `residualNeedSnapshotId` (`ObjectId`, ref `'ResidualNeedSnapshot'`, required, unique)
  - `citizenNeedProfileId` (`ObjectId`, ref `'CitizenNeedProfile'`, required)
  - `componentGaps` (embedded array):
    - `componentCode` (`String`, enum matching `NeedComponent.code`)
    - `gapCategories` (`[String]`, non-empty or `[]` when fully met, enum values: `['COVERAGE_GAP', 'EXCLUSION_GAP', 'ADEQUACY_GAP', 'ACCESS_FRICTION_GAP']`)
    - `primaryReasonCode` (`String`, required)
    - `relatedSchemeVersionIds` (`[ObjectId]`, ref `'SchemeVersion'`)
    - `blockingDocumentCodes` (`[String]`)
  - `assessedAt` (`Date`, required)
  - `schemaVersion` (`Number`, default `1`)
- **Indexes:** Unique `{ residualNeedSnapshotId: 1 }`, `{ citizenNeedProfileId: 1 }`.
- **Illustrative Example:**

```js
// Illustrative example — NOT real evaluation output
export const exampleGapAssessment = {
  residualNeedSnapshotId: '675000000000000000000501',
  citizenNeedProfileId: '675000000000000000000150',
  componentGaps: [
    {
      componentCode: 'tuition_fee',
      gapCategories: ['ADEQUACY_GAP', 'ACCESS_FRICTION_GAP'],
      primaryReasonCode: 'BENEFIT_CAP_BELOW_NEED_AND_MISSING_INCOME_CERT',
      relatedSchemeVersionIds: ['675000000000000000000202'],
      blockingDocumentCodes: ['income_certificate']
    },
    {
      componentCode: 'academic_hardware',
      gapCategories: ['COVERAGE_GAP'],
      primaryReasonCode: 'NO_SCHEME_IN_EXAMINED_KB_SCOPE',
      relatedSchemeVersionIds: [],
      blockingDocumentCodes: []
    }
  ],
  assessedAt: new Date(),
  schemaVersion: 1
};
```

---

### 3.10 `ConsentRecord` (Independent Collection: `consent_records`)

Append-only consent ledger enforcing strict separation between Consent 1 (individual assistance) and Consent 2 (optional JANASWARA secondary analytics).

- **Key Fields & Types:**
  - `subjectKey` (`String`, required — matches `CitizenProfile.subjectKey`)
  - `consentType` (`String`, required, enum: `['THOLAN_ASSISTANCE', 'JANASWARA_ANALYTICS']`)
  - `action` (`String`, required, enum: `['GRANTED', 'DECLINED', 'WITHDRAWN']`)
  - `granted` (`Boolean`, required)
  - `policyVersion` (`String`, required, e.g., `'1.0'`)
  - `language` (`String`, required, enum: `['ta', 'en']`)
  - `captureChannel` (`String`, required, enum: `['WEB_MODAL', 'VOICE_PROMPT', 'SETTINGS_PANEL']`)
  - `recordedAt` (`Date`, required)
  - `schemaVersion` (`Number`, default `1`)
- **Validation Expectations:** Ledger is strictly append-only (no in-place `updateOne` or `deleteOne` via application services). Effective consent status is computed from the most recent `recordedAt` entry for `(subjectKey, consentType)`.
- **Indexes:** `{ subjectKey: 1, consentType: 1, recordedAt: -1 }`.
- **Illustrative Example:**

```js
// Illustrative example
export const exampleConsentRecord = {
  subjectKey: 'subj_anon_98f2c1',
  consentType: 'JANASWARA_ANALYTICS',
  action: 'GRANTED',
  granted: true,
  policyVersion: '1.0',
  language: 'ta',
  captureChannel: 'WEB_MODAL',
  recordedAt: new Date(),
  schemaVersion: 1
};
```

---

### 3.11 `AuditEvent` (Independent Collection: `audit_events`)

Append-only operational governance trail recording scheme lifecycle transitions, KB edits, consent changes, and analytical export gate decisions.

- **Key Fields & Types:**
  - `eventType` (`String`, required, enum: `['SCHEME_VERSION_CREATED', 'SCHEME_SUBMITTED_FOR_REVIEW', 'SCHEME_PUBLISHED', 'INTERACTION_RULE_UPDATED', 'CONSENT_RECORDED', 'JANASWARA_EXPORT_ALLOWED', 'JANASWARA_EXPORT_BLOCKED']`)
  - `actorType` (`String`, required, enum: `['SYSTEM', 'CURATOR', 'ADMIN', 'CITIZEN']`)
  - `actorId` (`String`, required)
  - `targetCollection` (`String`, required)
  - `targetId` (`ObjectId | String`, required)
  - `summary` (`String`, required)
  - `metadata` (`Object`, sanitized—must never contain PII or secrets)
  - `occurredAt` (`Date`, required)
  - `schemaVersion` (`Number`, default `1`)
- **Indexes:** `{ targetCollection: 1, targetId: 1, occurredAt: -1 }`, `{ eventType: 1, occurredAt: -1 }`.
- **Illustrative Example:**

```js
// Illustrative example
export const exampleAuditEvent = {
  eventType: 'SCHEME_PUBLISHED',
  actorType: 'CURATOR',
  actorId: 'curator_admin_01',
  targetCollection: 'scheme_versions',
  targetId: '675000000000000000000202',
  summary: 'Published SchemeVersion v2 for TN_ILLUSTRATIVE_STUDENT_GRANT',
  metadata: { schemeCode: 'TN_ILLUSTRATIVE_STUDENT_GRANT', version: 2 },
  occurredAt: new Date(),
  schemaVersion: 1
};
```

---

## 4. Immutable Scheme Versioning

### Lifecycle State Machine

```text
DRAFT ──(submit for verification)──▶ UNDER_REVIEW ──(curator sign-off + source check)──▶ PUBLISHED
```

### Mandatory Versioning Rules

1. **Immutability After Publication:** Once a `SchemeVersion` transitions to `PUBLISHED`, its eligibility rules, benefit amounts, component mappings, documents, and `sourceIds` **must never be modified or overwritten**.
2. **New Version for Every Change:** Any correction, annual benefit revision, or GO amendment creates a new `SchemeVersion` document (`version + 1`) starting in `DRAFT`.
3. **Unique Compound Index:** `scheme_versions` enforces a unique compound index on `{ schemeId: 1, version: 1 }`.
4. **Source Preservation:** Every `SchemeVersion` preserves its historical `sourceIds` references to `SchemeSource` records; older sources are never deleted when a newer version is published.
5. **Exact Version Binding in Interactions:** `SchemeInteraction` documents must reference exact `SchemeVersion` `_id`s rather than floating `Scheme` codes, preventing silent rule drift across versions.
6. **Pointer Semantics Only:** `Scheme.currentPublishedVersion` (and `currentPublishedVersionId`) is **only** a discovery pointer to the latest active `PUBLISHED` version for new evaluations.
7. **Reproducible Historical Evaluations:** Because `ResidualNeedSnapshot` records exact `schemeVersionId` and `interactionIdsApplied` values, past citizen guidance and historical JANASWARA gap baselines remain 100% reproducible even years later.

---

## 5. JANASWARA Analytical Database (`janaswara_analytical`)

### Controlled Cross-Database Data Flow

```text
THOLAN Operational Database (tholan_operational)
        │
        ▼
Consent Verification (latest ConsentRecord: JANASWARA_ANALYTICS === true)
        │  (if declined/withdrawn -> HALT, zero analytical emission)
        ▼
Privacy & Aggregation Gateway (strip PII, drop raw text, coarsen quasi-identifiers, check k >= 10)
        │
        ▼
JANASWARA Analytical Database (janaswara_analytical)
```

### Mandatory Privacy & Governance Controls

1. **Separate Credentials & Least-Privilege Access:** `janaswara_analytical` uses dedicated database credentials isolated from `tholan_operational`.
2. **Zero Direct Operational Access:** JANASWARA aggregation jobs and dashboards **must never** connect to or query `tholan_operational` collections directly.
3. **Zero Raw Transcripts or Direct Identifiers:** Names, phone numbers, exact addresses, IDs, `citizenProfileId`, `conversationId`, and raw chat transcripts are strictly excluded from all analytical documents.
4. **Dual Independent, Optional Consent:** Consent 2 (`JANASWARA_ANALYTICS`) is strictly optional; declining never degrades THOLAN individual assistance.
5. **Consent Withdrawal Handling:** Withdrawing Consent 2 immediately blocks all future emissions at the Consent Verification gate and triggers the defined data-handling workflow (marking any pending unaggregated staged items for purge while documenting that already-published $k$-anonymised aggregate counts contain no linkable personal record).
6. **Small-Group Suppression & Re-Identification Checks:** All demographic/geographic slices falling below the minimum group threshold ($k \ge 10$) are suppressed before surfacing in `AggregatedNeed` or `ProposalEvidence`.
7. **Mandatory Human Review:** AI-assisted summaries in `PolicyProposal` are decision-support drafts only; human policy reviewers must review and record decisions in `ReviewRecord`.

### Analytical Database Models

#### 5.1 `AggregatedNeed` (`aggregated_needs`)
Stores $k$-anonymised, coarsened collective need and gap statistics (never individual citizen records).
- **Fields:** `aggregationWindow` (`{ from: Date, to: Date }`), `coarsenedCohort` (`{ district: String, educationTier: String, incomeBracket: String }`), `componentCode` (enum), `gapCategory` (`COVERAGE_GAP` | `EXCLUSION_GAP` | `ADEQUACY_GAP` | `ACCESS_FRICTION_GAP`), `affectedCitizenCount` (`Number`, integer >= `k`), `suppressionApplied` (`Boolean`), `minThresholdK` (`Number`, >= 10), `medianResidualPaise` (`Number | null`, integer paise), `kbVersionsObserved` (`[String]`), `schemaVersion` (`Number`).
- **Indexes:** `{ 'coarsenedCohort.district': 1, componentCode: 1, gapCategory: 1 }`.
- **Illustrative Example:**

```js
// Illustrative example — NOT real population statistics
export const exampleAggregatedNeed = {
  aggregationWindow: { from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-10-31T23:59:59Z') },
  coarsenedCohort: { district: 'Madurai', educationTier: 'UG_ARTS_SCIENCE', incomeBracket: '1L_TO_2_5L' },
  componentCode: 'hostel_living',
  gapCategory: 'ADEQUACY_GAP',
  affectedCitizenCount: 42,
  suppressionApplied: true,
  minThresholdK: 10,
  medianResidualPaise: 1800000,
  kbVersionsObserved: ['TN_ILLUSTRATIVE_STUDENT_GRANT@v2'],
  schemaVersion: 1
};
```

#### 5.2 `PolicyProposal` (`policy_proposals`)
Structured, evidence-backed policy intervention recommendation awaiting human expert review.
- **Fields:** `proposalCode` (`String`, unique), `version` (`Number`, integer >= 1), `interventionType` (`'NEW_SCHEME' | 'SCHEME_REVISION' | 'IMPLEMENTATION_IMPROVEMENT'`), `targetComponentCodes` (`[String]`), `targetGapCategories` (`[String]`), `title`, `problemStatement`, `aiDraftNarrative` (`{ text: String, isAiGeneratedDraft: true }`), `reviewStatus` (`'DRAFT' | 'PENDING_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED' | 'REJECTED'`), `evidenceIds` (`[ObjectId]`, ref `'ProposalEvidence'`), `schemaVersion` (`Number`).
- **Indexes:** Unique `{ proposalCode: 1, version: 1 }`, `{ reviewStatus: 1, createdAt: -1 }`.

#### 5.3 `ProposalEvidence` (`proposal_evidence`)
Traceable link between a `PolicyProposal` and the $k$-anonymised `AggregatedNeed` buckets + examined scheme versions supporting it.
- **Fields:** `policyProposalId` (`ObjectId`, ref `'PolicyProposal'`), `aggregatedNeedIds` (`[ObjectId]`, ref `'AggregatedNeed'`), `totalSampleSize` (`Number`, integer >= `k`), `suppressedSliceCount` (`Number`, integer >= 0), `examinedSchemeRefs` (`[{ schemeCode: String, version: Number }]`), `generatedAt` (`Date`), `schemaVersion` (`Number`).
- **Indexes:** `{ policyProposalId: 1 }`.

#### 5.4 `ReviewRecord` (`review_records`)
Immutable human-governance record capturing policy expert decisions, rationale, and approval timestamps.
- **Fields:** `policyProposalId` (`ObjectId`, ref `'PolicyProposal'`, required), `reviewerId` (`String`, required), `reviewerRole` (`'POLICY_REVIEWER' | 'DOMAIN_EXPERT' | 'ADMIN'`), `decision` (`'APPROVE' | 'REJECT' | 'REQUEST_CHANGES'`), `rationale` (`String`, required), `reviewedAt` (`Date`, required), `schemaVersion` (`Number`).
- **Indexes:** `{ policyProposalId: 1, reviewedAt: -1 }`.

---

## 6. Data Relationships (Entity Relationship Diagram)

The diagram below shows independent collection references (`||--o{`) versus embedded subdocuments (`||--||` / noted in labels) across both databases, separated by the Privacy & Aggregation Gateway.

```mermaid
erDiagram
    CitizenProfile ||--o{ CitizenNeedProfile : "owns (ref citizenProfileId)"
    CitizenProfile ||--o{ Conversation : "participates in (ref)"
    Conversation ||--o{ ConversationTurn : "contains turns (ref conversationId)"
    CitizenProfile ||--o{ ConsentRecord : "records consent (subjectKey)"

    Scheme ||--o{ SchemeVersion : "versions (ref schemeId)"
    SchemeVersion }o--|{ SchemeSource : "evidenced by (ref sourceIds)"
    SchemeVersion }o--o{ SchemeInteraction : "constrained by (ref schemeVersionIds)"

    NeedComponent ||--o{ CitizenNeedProfile : "classifies embedded needItems"
    CitizenNeedProfile ||--o{ ResidualNeedSnapshot : "evaluated into (ref citizenNeedProfileId)"
    SchemeVersion }o--o{ ResidualNeedSnapshot : "examined in kbScopeExamined"
    SchemeInteraction }o--o{ ResidualNeedSnapshot : "applied in interactionIdsApplied"

    ResidualNeedSnapshot ||--|| GapAssessment : "diagnosed by (ref residualNeedSnapshotId)"

    ConsentRecord ||--o{ PrivacyAggregationGateway : "gates Consent 2 (JANASWARA_ANALYTICS)"
    GapAssessment ||--o{ PrivacyAggregationGateway : "minimised & coarsened if consented"
    PrivacyAggregationGateway ||--o{ AggregatedNeed : "emits k-anonymised buckets"

    AggregatedNeed }o--o{ ProposalEvidence : "supports (ref aggregatedNeedIds)"
    PolicyProposal ||--o{ ProposalEvidence : "backed by (ref policyProposalId)"
    PolicyProposal ||--o{ ReviewRecord : "reviewed via (ref policyProposalId)"
```

### Embedded vs. Independently Referenced Summary

- **Embedded Data:**
  - `CitizenProfile.attributes` (attribute value + epistemic provenance map)
  - `CitizenNeedProfile.needItems` (decomposed need component requests)
  - `SchemeVersion.eligibilityRuleAst`, `SchemeVersion.benefits`, `SchemeVersion.requiredDocuments`
  - `ResidualNeedSnapshot.schemeVerdicts` and `ResidualNeedSnapshot.componentBreakdowns`
  - `GapAssessment.componentGaps`
- **Independently Referenced Records:**
  - `CitizenProfile` ↔ `CitizenNeedProfile` ↔ `ResidualNeedSnapshot` ↔ `GapAssessment`
  - `Scheme` ↔ `SchemeVersion` ↔ `SchemeSource` and `SchemeVersion` ↔ `SchemeInteraction`
  - `ConsentRecord` and `AuditEvent` (append-only governance ledgers)
  - `AggregatedNeed`, `ProposalEvidence`, `PolicyProposal`, and `ReviewRecord` inside `janaswara_analytical` (zero foreign keys back to `tholan_operational`)

---

## 7. Approved Phase 2 Implementation Sequence

Phase 2 will be implemented incrementally in five gated stages:

1. **Stage 1 — Foundation *(First Implementation Milestone — Scope Limited to These 4 Models)***
   - `NeedComponent`
   - `Scheme`
   - `SchemeVersion`
   - `SchemeSource`
2. **Stage 2 — Citizen Data** *(Detailed Design: [PHASE_2_STAGE_2_CITIZEN_SCHEMA.md](PHASE_2_STAGE_2_CITIZEN_SCHEMA.md))*
   - `CitizenProfile`
   - `CitizenNeedProfile` *(plus `Conversation` / `ConversationTurn` when dialogue persistence begins)*
3. **Stage 3 — Scheme Interactions & Governance**
   - `SchemeInteraction`
   - `ConsentRecord`
   - `AuditEvent`
4. **Stage 4 — Evaluation**
   - `ResidualNeedSnapshot`
   - `GapAssessment`
5. **Stage 5 — JANASWARA**
   - `AggregatedNeed`
   - `PolicyProposal`
   - `ProposalEvidence`
   - `ReviewRecord`

---

## 8. Mandatory Engineering Constraints

1. **Plain JavaScript ES Modules only** across all backend, schema, engine, and worker modules (no TypeScript).
2. **Mongoose** for MongoDB persistence across the two isolated database connections.
3. **Zod** for runtime input, contract, and AST validation.
4. **Integer paise** for all monetary storage and calculations (`100 paise = ₹1 INR`).
5. **Explicit enums and strict schema validation** (no silent coercion or arbitrary unvalidated fields).
6. **Appropriate unique indexes and reference validation** (including `{ schemeId: 1, version: 1 }` and append-only ledger indexes).
7. **Published `SchemeVersion` records are immutable**; edits always create a new version.
8. **Traceable source evidence** (`SchemeSource`) is mandatory for every verified scheme benefit and eligibility rule.
9. **Epistemic honesty:** Unknown or unverified scheme information must never be presented as verified fact.
10. **No eligibility engine implementation** in Phase 2 foundation work (Stage 1 builds schemas/models only).
11. **No LLM-based eligibility decisions** (eligibility remains strictly deterministic in subsequent phases).
12. **No direct operational database access from JANASWARA** (all analytical data must pass through Consent Verification and the Privacy/Aggregation Gateway).
