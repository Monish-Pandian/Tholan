# Phase 2 Stage 2 — Universal Citizen Data Schema Architecture (`CitizenProfile` & `CitizenNeedProfile`)

> [!NOTE]
> **Document Status:** Implemented & Remediated Specification (`Phase 2 Stage 2` on `tholan_operational`)
> This document defines the **universal citizen** MongoDB + Mongoose + Zod schema architecture for **Phase 2 Stage 2** (`CitizenProfile` and `CitizenNeedProfile`) inside `tholan_operational`. **Students in Tamil Nadu are only the initial pilot population, not the exclusive user base of THOLAN.** This design supports any citizen across welfare domains without assuming student status, occupation, or demographic group, while preserving 100% compatibility with the completed **Stage 1** foundation (`NeedComponent`, `Scheme`, `SchemeVersion`, `SchemeSource`, commit `ff54783`).

---

## 1. Universal Citizen Principles & Stage 1 Compatibility

- **Universal Entry Point:** `CitizenProfile` models any individual seeking assistance (student, farmer, daily-wage worker, senior citizen, person with disability, patient, homemaker, entrepreneur). No occupation-specific or student-specific fields are mandatory.
- **Two-Model Implementation Scope Preserved:** Stage 2 implements **two** Mongoose models in `tholan_operational`:
  1. `CitizenProfile` (`citizen_profiles`) — minimal universal identity + structured, domain-tagged optional `eligibilityFacts`.
  2. `CitizenNeedProfile` (`citizen_need_profiles`) — immutable, versioned multi-domain welfare needs referencing Stage 1 `NeedComponent`.
- **Stage 1 Foundation Preserved Unchanged:**
  - Stage 1 `NeedComponent` (`need_components`) keeps its initial 6 Tamil Nadu student-welfare pilot codes (`tuition_fee`, `hostel_living`, `stipend_allowance`, `academic_hardware`, `commute_transport`, `exam_coaching_fee`) untouched.
  - Stage 1 `Scheme`, `SchemeVersion`, and `SchemeSource` remain untouched. Monetary amounts remain **integer paise** (`100 paise = ₹1 INR`).
- **Strictly Out of Scope in Stage 2:** No `Conversation`/`ConversationTurn`, eligibility engine, `SchemeInteraction`, `ResidualNeedSnapshot`, `GapAssessment`, `ConsentRecord`, `AuditEvent`, JWT auth, LLM extraction, or `janaswara_analytical` models.
- **Canonical Attribute Vocabulary (`attributeVocabulary.js` v1.0.0):** Controlled versioned plain-JavaScript dictionary defining 33 attributes across 10 core domains (`INTEGER_PAISE`, `INTEGER_SCALAR`, `BOOLEAN`, `STRING_CODE`, `STRING_ARRAY`) compatible with Stage 1 `SchemeVersion.requiredAttributeKeys`, without adding a third Mongoose collection.

---

## 2. Universal `CitizenProfile` Design (`citizen_profiles`)

### Minimal Universal Core

`CitizenProfile` keeps top-level identity fields strictly minimal so every citizen can start with only an internal identifier and language preference:

| Field | Type / Enum | Required / Optional | Sensitive / Identifying? | Purpose & Establishment |
|---|---|---|---|---|
| `subjectKey` | `String` (CSPRNG UUIDv4, unique) | **Required** | Pseudonymous internal key (not direct PII) | Links `CitizenNeedProfile` and future `ConsentRecord` without real-world IDs. Generated server-side; never derived from Aadhaar/phone. |
| `preferredLanguage` | `Enum`: `'ta' \| 'en'` *(extensible)* | **Required** (default `'en'`) | Non-identifying | Controls bilingual guidance and error messaging. Citizen-selected. |
| `sessionMode` | `Enum`: `'ANONYMOUS_EPHEMERAL' \| 'REGISTERED_LINKED'` | **Required** (default `'ANONYMOUS_EPHEMERAL'`) | Non-identifying | Separates short-lived unauthenticated sessions from persistent linked accounts. Set by session service. |
| `location` | `{ state: ProvenanceValue<String> \| null, district: ProvenanceValue<String> \| null }` | **Optional** (default `null`) | `state`: low; `district`: moderate quasi-identifier | Collected **only** when location is needed to scope state/district schemes. Exact street addresses, door numbers, and GPS coordinates are forbidden. |
| `eligibilityFacts` | Bounded array of typed `EligibilityFact` subdocuments (max `100`, unique `(attributeKey, validityPeriod.periodType, validityPeriod.periodCode)`) | **Optional** (default `[]`) | Varies by domain (strict PII-key denylist enforced) | Holds domain-specific eligibility facts collected progressively as required by candidate schemes. |
| `documentPossession` | Bounded array/map of `{ docCode: String, status: 'POSSESSED' \| 'MISSING' \| 'PENDING' \| 'UNKNOWN', provenance, updatedAt }` | **Optional** (default `[]`) | Low (status flags only; no document serial/ID numbers) | Tracks access/documentation readiness separately from nominal eligibility. |
| `expiresAt` | `Date \| null` | **Required** when `ANONYMOUS_EPHEMERAL`; `null` otherwise | System metadata | Enables automatic MongoDB TTL purge for ephemeral sessions. |
| `deletedAt` | `Date \| null` | **Optional** (default `null`) | System metadata | Supports soft-deletion / erasure lifecycle before hard purge. |
| `schemaVersion` | `Number` (int `>= 1`, default `1`) | **Required** | System metadata | Schema migration version. |
| `createdAt`, `updatedAt` | `Date` (Mongoose `timestamps: true`) | **Required** | System metadata | Operational audit timestamps. |

**Explicitly Forbidden Personal Data (Never Stored in `CitizenProfile`):**
- Legal full names, parents'/spouse names, phone numbers, email addresses
- National or state ID numbers (Aadhaar, PAN, Voter ID, Ration Card, Passport, UDYAM, Farmer ID numbers)
- Bank account numbers, UPI IDs, IFSC codes
- Exact residential addresses, pin-level coordinates, or raw biometric/medical files

---

## 3. Domain-Specific Eligibility Facts (`eligibilityFacts`)

### Architectural Evaluation: Embedded Bounded Subdocuments vs. Separate `CitizenFact` Collection

| Criterion | Option A: Embedded Bounded `eligibilityFacts[]` in `CitizenProfile` | Option B: Separate `citizen_facts` Collection |
|---|---|---|
| **Read/Write Atomicity** | Single atomic document read loads universal profile + all known facts for multi-domain scheme matching without `$lookup` joins. | Requires multi-collection reads/joins on every dialogue turn and lacks cross-document ACID transactions on standalone MongoDB. |
| **Document Size Risk** | A citizen typically has 5–30 eligibility facts (~3–10 KB), far below MongoDB's 16 MB BSON limit when array length (`<= 100`) and `assertionHistory` (`<= 5`) are capped. | Unbounded growth handled natively, at the cost of extra collection & index overhead. |
| **Stage 2 Scope Alignment** | Preserves the strict **two-model** Stage 2 implementation scope (`CitizenProfile` and `CitizenNeedProfile`). | Introduces a third operational collection/model unnecessarily early. |

**Technical Decision:** **Embed `eligibilityFacts` as a bounded, strictly typed subdocument array inside `CitizenProfile`**, capped at `100` active facts per profile and `10` entries per `assertionHistory[]`. If future longitudinal multi-year profiles exceed this bound, `eligibilityFacts` can be migrated cleanly to an independent `citizen_facts` collection keyed by `(citizenProfileId, attributeKey)` because each fact already carries self-contained metadata.

**Assertion History Capacity & Overflow Policy (`MAX_ASSERTION_HISTORY = 10`):**
- When an `eligibilityFacts[]` entry reaches 10 stored `assertionHistory` entries, any 11th update/assertion is **explicitly rejected with `409 ConflictError` (`ASSERTION_HISTORY_LIMIT_REACHED`)** rather than creating an unbounded array or silently discarding older assertions.
- If the rejected 11th assertion conflicts with the active fact value, `hasConflict: true` and `verificationStatus: 'DISPUTED'` are preserved/flagged on the fact alongside a `discrepancyNote`, ensuring neither historical evidence nor conflict awareness is silently lost.

### Supported Domains & Strict Typed Fact Schema

**No unrestricted generic object (`Schema.Types.Mixed` blob) is permitted.** Every `EligibilityFact` must pass a discriminated Zod + Mongoose schema covering these controlled domains:

- `DEMOGRAPHIC_GENERAL` *(e.g., `ageYears`, `birthYear`, `gender`, `householdSize`, `maritalStatus`, `residenceType`)*
- `EDUCATION` *(e.g., `educationLevel`, `institutionType`, `courseStream`, `isHosteller`, `studiedInGovtSchool6To12`, `isFirstGenerationGraduate`)*
- `AGRICULTURE` *(e.g., `landHoldingCents`, `farmerCategory`, `irrigationSource`, `cropSeasonType`, `isTenantFarmer`)*
- `EMPLOYMENT` *(e.g., `employmentStatus`, `isOrganisedSector`, `unorganisedWorkerCategory`, `yearsOfExperience`)*
- `INCOME_ECONOMIC` *(e.g., `annualFamilyIncomePaise`, `monthlyHouseholdIncomePaise`, `bplCardStatus`, `isIncomeTaxPayer`)*
- `HOUSING` *(e.g., `housingTenureStatus`, `ownsPuccaHouse`, `urbanOrRuralWard`)*
- `HEALTHCARE` *(e.g., `hasChronicConditionFlag`, `hospitalisationRequiredFlag`, `publicInsuranceEnrolled`)*
- `DISABILITY` *(e.g., `hasBenchmarkDisability`, `disabilityPercentage`, `disabilityCategoryGroup`)*
- `SOCIAL_WELFARE` *(e.g., `socialCategory`, `isSingleParentHousehold`, `isSeniorCitizen`, `isDestituteOrWidow`)*
- `ENTREPRENEURSHIP_MSME` *(e.g., `enterpriseStage`, `businessSector`, `annualTurnoverPaise`, `isWomenLedEnterprise`)*

#### `EligibilityFact` Structure (Zod-Discriminated & Mongoose-Validated)

- `attributeKey` (`String`, required, `/^[a-zA-Z][a-zA-Z0-9_]{1,99}$/` — Zod rejects any key matching PII denylist patterns such as `aadhaar|pan|phone|mobile|email|bank|ifsc|account|address|fullName|dob`)
- `domain` (`Enum` of the 10 domains above, required)
- `valueType` (`Enum`: `['INTEGER_PAISE', 'INTEGER_SCALAR', 'BOOLEAN', 'STRING_CODE', 'STRING_ARRAY']`, required)
- `value` (strictly validated against `valueType`: integer `>= 0` for `INTEGER_PAISE`, finite integer for `INTEGER_SCALAR`, boolean for `BOOLEAN`, bounded slug/string for `STRING_CODE`, bounded array of strings for `STRING_ARRAY`; `null` **only** when `provenance === 'UNKNOWN'`)
- `unit` (`String | null` — required for quantitative values, e.g., `'PAISE_PER_YEAR'`, `'YEARS'`, `'PERCENT'`, `'LAND_CENTS'`, `'PERSONS'`; `null` for booleans/codes)
- `provenance` (`Enum`: `['CITIZEN_REPORTED', 'DOCUMENT_VERIFIED', 'SYSTEM_INFERRED', 'UNKNOWN']`, required)
- `verificationStatus` (`Enum`: `['UNVERIFIED', 'VERIFIED', 'DISPUTED', 'UNKNOWN']`, required)
- `confidence` (`Number | null` — `0..1` required when `SYSTEM_INFERRED`; `null` otherwise)
- `validityPeriod`:
  - `periodType`: `'OPEN_ENDED' | 'ANNUAL_FY' | 'ACADEMIC_YEAR' | 'SEASONAL' | 'DATE_BOUNDED'`
  - `periodCode`: `String` (e.g., `'CURRENT'`, `'FY_2026_2027'`, `'2026-2027'`, `'KHARIF_2026'`)
  - `effectiveFrom`: `Date | null`
  - `effectiveTo`: `Date | null` (`effectiveTo > effectiveFrom` when both set)
- `sourceRef` (`String | null` — opaque reference matching `/^[A-Za-z0-9_.:/-]{1,120}$/`; never raw PII)
- `discrepancyNote` (`String | null`)
- `assertionHistory` (bounded array `<= 10` of `{ value, valueType, provenance, verificationStatus, confidence, sourceRef, recordedAt, note }`)
- `updatedAt` (`Date`, required)

### Free-Text Bounds & Limitations
- Free-text and tag inputs (`categoricalRequest.itemLabel` max 120 chars, `categoricalRequest.notes` max 200 chars, `supersessionReason` max 200 chars, structured `conditions` / `itemCategory` slugs max 60 chars, `sourceRef` opaque reference regex) are length-bounded and passed through lightweight local heuristics rejecting control characters, emails, PAN numbers, 12-digit ID numbers, and Indian mobile numbers.
- **Explicit Limitation:** Key-name denylisting and local regex heuristics **do not guarantee PII-free free text** (e.g., an unstructured name or street description without recognizable ID formatting cannot be reliably detected without external NLP/PII classifiers, which are excluded in Stage 2).

### Progressive Data Collection & Provenance Rules

1. **Demand-Driven Slot Acquisition:** Citizens are never presented with a monolithic demographic form. Attributes are requested **only** when a candidate `SchemeVersion.requiredAttributeKeys` requires that `attributeKey` for one of the citizen's expressed needs.
2. **No Assumed Defaults or Demographic Stereotyping:** The system must never infer occupation, income, caste, gender, disability, or student status from other attributes or default missing values to `false`/`0`. Any uncollected attribute evaluates as `UNKNOWN`.
3. **Conflict Resolution (`CITIZEN_REPORTED` vs. `DOCUMENT_VERIFIED`):** Prior claims are preserved in `assertionHistory[]`. When a `DOCUMENT_VERIFIED` fact contradicts a `CITIZEN_REPORTED` value, `DOCUMENT_VERIFIED` becomes the active `value`, `verificationStatus` is set to `'DISPUTED'` with a `discrepancyNote`, and precedence remains: `DOCUMENT_VERIFIED > CITIZEN_REPORTED > SYSTEM_INFERRED (treated as UNKNOWN) > UNKNOWN`.

### Illustrative Universal `CitizenProfile` Examples (Plain JS ESM)

```js
// Illustrative Example A — Farmer + Healthcare Citizen (NOT real citizen data)
export const exampleFarmerCitizenProfile = {
  subjectKey: '7b41c8e0-1122-4c99-8a31-90b34122a001',
  preferredLanguage: 'ta',
  sessionMode: 'ANONYMOUS_EPHEMERAL',
  location: {
    state: { value: 'Tamil Nadu', provenance: 'CITIZEN_REPORTED', verificationStatus: 'UNVERIFIED', updatedAt: new Date() },
    district: { value: 'Thanjavur', provenance: 'CITIZEN_REPORTED', verificationStatus: 'UNVERIFIED', updatedAt: new Date() }
  },
  eligibilityFacts: [
    {
      attributeKey: 'landHoldingCents',
      domain: 'AGRICULTURE',
      valueType: 'INTEGER_SCALAR',
      value: 150, // 1.50 acres represented as integer cents
      unit: 'LAND_CENTS',
      provenance: 'CITIZEN_REPORTED',
      verificationStatus: 'UNVERIFIED',
      confidence: null,
      validityPeriod: { periodType: 'OPEN_ENDED', periodCode: 'CURRENT', effectiveFrom: null, effectiveTo: null },
      sourceRef: null,
      discrepancyNote: null,
      assertionHistory: [],
      updatedAt: new Date()
    },
    {
      attributeKey: 'annualFamilyIncomePaise',
      domain: 'INCOME_ECONOMIC',
      valueType: 'INTEGER_PAISE',
      value: 9500000,
      unit: 'PAISE_PER_YEAR',
      provenance: 'DOCUMENT_VERIFIED',
      verificationStatus: 'VERIFIED',
      confidence: null,
      validityPeriod: { periodType: 'ANNUAL_FY', periodCode: 'FY_2026_2027', effectiveFrom: new Date('2026-04-01T00:00:00Z'), effectiveTo: new Date('2027-03-31T23:59:59Z') },
      sourceRef: 'doc_check_placeholder_01',
      discrepancyNote: null,
      assertionHistory: [],
      updatedAt: new Date()
    }
  ],
  documentPossession: [],
  expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  deletedAt: null,
  schemaVersion: 1
};
```

---

## 4. Generalised `CitizenNeedProfile` Design (`citizen_need_profiles`)

### Universal Need Profile Structure

`CitizenNeedProfile` stores a citizen's expressed welfare needs across **one or multiple domains simultaneously**, using immutable versioned snapshots (`DRAFT → ACTIVE → SUPERSEDED`, plus controlled privacy transition to `ARCHIVED`) partitioned by the period identity:

**`(citizenProfileId, assessmentPeriod.periodType, assessmentPeriod.periodCode, version)`**

This ensures period identities such as `ACADEMIC_YEAR:2026-2027` and `ANNUAL_FY:2026-2027` coexist cleanly without colliding.

- **Top-Level Fields:**
  - `citizenProfileId` (`ObjectId | null`, ref `'CitizenProfile'` — required while `isAnonymized === false`; explicitly set to `null` upon privacy erasure anonymization)
  - `assessmentPeriod` *(replaces student-only `academicYear` as universal scope; per-`periodType` rules validated in both Zod & Mongoose)*:
    - `periodType`: `'ANNUAL_FY' | 'ACADEMIC_YEAR' | 'SEASONAL' | 'ONE_TIME' | 'ONGOING'`
    - `periodCode`:
      - `ANNUAL_FY`: `FY_YYYY_YYYY` or `YYYY-YYYY` (`end = start + 1`, date span `<= 367` days)
      - `ACADEMIC_YEAR`: `YYYY-YYYY` (`end = start + 1`, date years consistent)
      - `SEASONAL`: `<SEASON>_YYYY` (`KHARIF`, `RABI`, `ZAID`, `SUMMER`, `WINTER`, `MONSOON`, `SPRING`, `AUTUMN`)
      - `ONE_TIME`: `ONE_TIME_<SUFFIX>`
      - `ONGOING`: `ONGOING` or `ONGOING_<SUFFIX>` (`endDate` must be `null`)
    - `startDate`: `Date | null`
    - `endDate`: `Date | null` (`endDate > startDate` and requires `startDate` when provided)
  - `version` (`Number`, integer `>= 1`, required)
  - `lifecycleStatus` (`Enum`: `['DRAFT', 'ACTIVE', 'SUPERSEDED', 'ARCHIVED']`, required, default `'DRAFT'`)
  - `isCurrentForPeriod` (`Boolean`, required, default `false` — at most one `true` per `(citizenProfileId, assessmentPeriod.periodType, assessmentPeriod.periodCode)`)
  - `previousVersionId` (`ObjectId | null`, ref `'CitizenNeedProfile'` — cleared to `null` upon erasure anonymization)
  - `supersessionReason` (`String | null`, max 200 chars)
  - `isAnonymized` (`Boolean`, required, default `false`), `anonymizedAt` (`Date | null`), `retentionExpiresAt` (`Date | null` — 180-day TTL purge on anonymized structural audit stubs)
  - `needItems` (embedded array, `min 1`, `max 25`, unique `componentCode` per profile):
    - `needComponentId` (`ObjectId`, ref `'NeedComponent'`, required)
    - `componentCode` (`String`, required — **validated dynamically against active `NeedComponent` records**)
    - `domain` (`String`, uppercase code, required)
    - `needCategory` (`Enum`: `['QUANTITATIVE_MONETARY', 'QUANTITATIVE_NON_MONETARY', 'CATEGORICAL_ITEM']`, required)
    - `monetaryAmount` (`{ amountPaise (safe int >= 1), inputUnit, period, normalisedAnnualPaise (safe int | null) } | null` — for `QUANTITATIVE_MONETARY` only)
    - `nonMonetaryQuantity` (`{ value (safe int >= 1), scale (int 0..4), unit, period, canonicalValue (= value * 10^scale, Number.isSafeInteger) } | null` — for `QUANTITATIVE_NON_MONETARY` only, zero fabricated monetary conversion)
    - `categoricalRequest` (`{ itemCategory, itemLabel, notes } | null` — for `CATEGORICAL_ITEM` only, zero fabricated monetary/numeric conversion)
    - `urgency` (`Enum`: `['UNSPECIFIED', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']`, default `'UNSPECIFIED'` — never assumed)
    - `conditions` (`[String]`, max `20`, structured tags)
    - `provenance` (`Enum`: `['CITIZEN_REPORTED', 'DOCUMENT_VERIFIED', 'SYSTEM_INFERRED', 'UNKNOWN']`, required)
    - `verificationStatus` (`Enum`: `['UNVERIFIED', 'VERIFIED', 'DISPUTED', 'UNKNOWN']`, required)
    - `confidence` (`Number | null`, `0..1` required when `SYSTEM_INFERRED`)
    - `sourceRef` (`String | null`)

### Supported Measurement Types, Extensible Unit Vocabulary & Safe-Integer Arithmetic

- **Stage 2 Controlled Non-Monetary Units (`measurementUnits.js` v1.0.0):**
  - `DEVICE_COUNT` (discrete device count, `maxScale: 0`)
  - `ITEM_COUNT` (discrete kit/supply item count, `maxScale: 2`)
  - `SERVICE_UNIT` (support/service session units, `maxScale: 2`)
  - `KILOGRAM` (mass, `maxScale: 4`)
  - `LITRE` (volume, `maxScale: 4`)
  - `KILOWATT_HOUR` (electrical energy, `maxScale: 4`)
  - `HOUR` (training/support duration, `maxScale: 4`)
- **Safe-Integer Overflow Protection:** Every monetary `amountPaise`, `normalisedAnnualPaise`, `nonMonetaryQuantity.value`, and computed `canonicalValue = value * 10^scale` validates `Number.isSafeInteger(...)` plus pre-multiplication overflow bounds (`value <= Math.floor(Number.MAX_SAFE_INTEGER / (10 ** scale))`) without silent rounding or clamping.
- **Stage 1 `NeedComponent` Compatibility Boundary:** Stage 1 (`backend/src/modules/needComponents/needComponent.schema.js`) was intentionally kept frozen in Stage 2 and currently restricts persistent `NeedComponent` documents to `measurementType: ['QUANTITATIVE_MONETARY', 'CATEGORICAL_ITEM']` and `canonicalUnit: ['PAISE_PER_YEAR', 'PAISE_PER_MONTH', 'ONE_TIME_PAISE', 'DEVICE_COUNT']`. Consequently, while Stage 2 schemas, unit registry, and arithmetic fully support all 7 non-monetary units without monetary conversion, persisting a `CitizenNeedProfile` item backed by `NeedComponent` in MongoDB currently accepts only `DEVICE_COUNT` (for non-monetary) until an authorized Stage 1 schema amendment expands `NeedComponent` codes and units. This is not universal measurement coverage.

### Stage 1 Compatibility & Controlled `NeedComponent` Vocabulary Expansion

Stage 1's `NeedComponent` (`need_components`) already defines the exact structural contract needed to expand beyond student welfare **without redesigning Stage 1 schemas**:
1. **Current Pilot Vocabulary (Unchanged in Stage 1):** The 6 existing codes (`tuition_fee`, `hostel_living`, `stipend_allowance`, `academic_hardware`, `commute_transport`, `exam_coaching_fee`) remain the only active records for the Tamil Nadu Student Welfare pilot.
2. **How `CitizenNeedProfile` Stays Future-Proof:** Rather than hardcoding a student-only enum in `CitizenNeedProfile`, `CitizenNeedProfile` validates `componentCode` and `needComponentId` **against active `NeedComponent` documents** in `tholan_operational` and verifies `measurementType` / `unit` / `period` consistency dynamically.
3. **Future Vocabulary Expansion Path (Illustrative Only — Not Added Now):** When new domains launch, curators register new `NeedComponent` records through the controlled `NeedComponent` governance endpoint (adding `domain` metadata or mapping codes cleanly):
   - **Agriculture:** e.g., `crop_input_support` (`QUANTITATIVE_MONETARY`, `ONE_TIME_PAISE`), `irrigation_equipment` (`CATEGORICAL_ITEM`, `DEVICE_COUNT`)
   - **Healthcare:** e.g., `medical_treatment_expense` (`QUANTITATIVE_MONETARY`, `ONE_TIME_PAISE`), `assistive_medical_device` (`CATEGORICAL_ITEM`, `DEVICE_COUNT`)
   - **Housing:** e.g., `shelter_construction_grant` (`QUANTITATIVE_MONETARY`, `ONE_TIME_PAISE`), `rental_housing_support` (`QUANTITATIVE_MONETARY`, `PAISE_PER_MONTH`)
   - **Livelihood & Employment:** e.g., `vocational_skill_training` (`QUANTITATIVE_MONETARY` or `CATEGORICAL_ITEM`), `livelihood_working_capital` (`QUANTITATIVE_MONETARY`, `ONE_TIME_PAISE`)
   - **Food Security:** e.g., `household_nutrition_ration` (`CATEGORICAL_ITEM`, `ITEM_COUNT` / `DEVICE_COUNT`)
   - **Accessibility:** e.g., `mobility_assistive_aid` (`CATEGORICAL_ITEM`, `DEVICE_COUNT`)
   - **Education (Pilot):** Existing 6 Stage 1 codes.
   *(Note: Non-monetary items such as wheelchairs, ration kits, solar pumps, or laptops are always represented as `CATEGORICAL_ITEM` with discrete counts and `categoricalRequest`, never converted into arbitrary rupee estimates.)*

---

## 5. Multi-Domain Scheme Matching Compatibility

In future phases (Stage 3/4), universal citizen data connects cleanly to verified Stage 1 `SchemeVersion` records:

```mermaid
flowchart LR
    CP["CitizenProfile: subjectKey, optional location, typed eligibilityFacts"] -->|"facts keyed by attributeKey + validityPeriod + provenance"| EE["Future Deterministic Eligibility Engine"]
    CNP["CitizenNeedProfile: multi-domain needItems"] -->|"componentCode and normalised demand"| SM["Future Scheme Matching and Residual-Need Engine"]
    NC["Stage 1 NeedComponent: types and units"] -->|"validates types and units"| CNP
    SV["Stage 1 SchemeVersion: eligibilityConditions, requiredAttributeKeys, benefits"] -->|"evaluates attributeKey predicates against facts"| EE
    EE -->|"ELIGIBLE / INELIGIBLE / UNKNOWN"| SM
```

**Multi-Domain Evaluation Flow:**
1. A citizen expresses simultaneous needs (e.g., `tuition_fee` under `EDUCATION` + `medical_treatment_expense` under `HEALTHCARE` in one `CitizenNeedProfile`).
2. Candidate `SchemeVersion` documents are discovered by matching `SchemeVersion.benefits[].componentCode` against `CitizenNeedProfile.needItems[].componentCode`.
3. The future rule engine inspects the union of `SchemeVersion.requiredAttributeKeys` for those candidate schemes and looks up matching `attributeKey` entries in `CitizenProfile.eligibilityFacts[]` (checking `validityPeriod`).
4. Any `attributeKey` missing from `eligibilityFacts[]` or carrying `provenance: 'SYSTEM_INFERRED'` / `'UNKNOWN'` evaluates as `UNKNOWN` in 3-valued logic and triggers targeted follow-up questions **only** for those missing attributes.

---

## 6. Relationships, Indexes & Integrity Rules

### Entity Relationship Diagram

```mermaid
erDiagram
    CitizenProfile ||--o{ CitizenNeedProfile : "owns versions (ref citizenProfileId)"
    NeedComponent ||--o{ CitizenNeedProfile : "validates needItems (ref needComponentId)"
```

### Index Design

| Collection | Index Definition | Type / Purpose |
|---|---|---|
| `citizen_profiles` | `{ subjectKey: 1 }` | **Unique** lookup by opaque pseudonymous key |
| `citizen_profiles` | `{ expiresAt: 1 }` (`expireAfterSeconds: 0`, partial filter `{ sessionMode: 'ANONYMOUS_EPHEMERAL', expiresAt: { $type: 'date' } }`) | **TTL** automatic cleanup of ephemeral sessions |
| `citizen_profiles` | `{ deletedAt: 1, updatedAt: -1 }` | Erasure/retention sweep queries |
| `citizen_profiles` | `{ 'eligibilityFacts.attributeKey': 1, 'eligibilityFacts.domain': 1 }` | Optional diagnostic lookups by fact domain/key |
| `citizen_need_profiles` | `{ citizenProfileId: 1, 'assessmentPeriod.periodType': 1, 'assessmentPeriod.periodCode': 1, version: 1 }` *(partial `citizenProfileId: { $type: 'objectId' }`)* | **Unique** immutable version sequence per citizen & period identity (`periodType + periodCode`) |
| `citizen_need_profiles` | `{ citizenProfileId: 1, 'assessmentPeriod.periodType': 1, 'assessmentPeriod.periodCode': 1, isCurrentForPeriod: 1 }` *(partial `{ isCurrentForPeriod: true, citizenProfileId: { $type: 'objectId' } }`)* | **Partial Unique** ensuring at most one current `ACTIVE` need profile per period identity |
| `citizen_need_profiles` | `{ citizenProfileId: 1, 'assessmentPeriod.periodType': -1, 'assessmentPeriod.periodCode': -1, version: -1 }` | Fast current + historical version retrieval |
| `citizen_need_profiles` | `{ 'needItems.componentCode': 1, 'needItems.domain': 1 }` | Multi-domain component queries |
| `citizen_need_profiles` | `{ retentionExpiresAt: 1 }` (`expireAfterSeconds: 0`, partial `{ isAnonymized: true, lifecycleStatus: 'ARCHIVED', retentionExpiresAt: { $type: 'date' } }`) | **TTL** purge of anonymized structural stubs after 180-day retention window |

### Historical Versioning, Controlled Transition Capability & Standalone Recovery

- `ACTIVE`, `SUPERSEDED`, and `ARCHIVED` `CitizenNeedProfile` records are **immutable** across `.save()`, query updates/replaces, and Mongoose 8 document/query delete hooks. Unforgeable single-use 256-bit CSPRNG capability tokens (`VALID_TRANSITION_TICKETS`) replace plain boolean query flags so only explicit service transitions (`DRAFT_TO_ACTIVE`, `ACTIVE_TO_SUPERSEDED`, `SUPERSEDED_TO_ACTIVE_RECOVERY`, `PRIVACY_ERASURE_ANONYMIZE`) can run narrow state updates.
- **Standalone MongoDB Supersession Recovery:** Local standalone `mongod` does not support multi-document ACID transactions. During `supersedeNeedProfile`, if Write 2 (`create v+1`) fails after Write 1 marked `v` `SUPERSEDED`, compensating rollback immediately restores `v` to `ACTIVE` (`isCurrentForPeriod: true`) and throws `SUPERSESSION_ROLLED_BACK`. If a crash/double failure interrupts rollback (`SUPERSESSION_RECONCILIATION_REQUIRED`), `POST /api/v1/citizens/profiles/:profileId/needs/reconcile-period` idempotently restores the latest non-anonymized `SUPERSEDED` snapshot as `ACTIVE`.

---

## 7. Privacy, Erasure & Security Controls

1. **Data Minimisation & Zero Demographic Assumptions:** No mandatory demographic, occupation, or student attributes; progressive collection asks only for attributes required by candidate schemes.
2. **Attribute-Level Provenance & Explicit Uncertainty:** Every fact carries `provenance`, `verificationStatus`, `validityPeriod`, and bounded `assertionHistory[]`; `UNKNOWN` is first-class and never coerced to a default.
3. **PII Exclusion & Free-Text Guardrails:** Direct identifiers (names, Aadhaar, PAN, phone, email, bank details, street addresses) are excluded by attribute denylists and lightweight regex checks on free text, while explicitly noting regex filters cannot catch unstructured personal text.
4. **Privacy-Safe Erasure Across All Snapshot Lifecycle Statuses (`eraseCitizenProfile`):**
   - `CitizenProfile`: `location`, `eligibilityFacts`, `documentPossession` scrubbed immediately, `deletedAt` set, `subjectKey` rotated to an unrelated `erased_<uuid>` tombstone, and `expiresAt` set to `now` for `ANONYMOUS_EPHEMERAL`.
   - `DRAFT` `CitizenNeedProfile`: hard-deleted immediately.
   - `ACTIVE`, `SUPERSEDED`, and non-anonymized `ARCHIVED` snapshots: transitioned via controlled `PRIVACY_ERASURE_ANONYMIZE` capability to `ARCHIVED` (`isCurrentForPeriod: false`, `isAnonymized: true`, `anonymizedAt`, `retentionExpiresAt: +180 days`), stripping `citizenProfileId: null`, `previousVersionId: null`, `sourceRef: null`, `conditions: []`, `supersessionReason: '[REDACTED_ON_ERASURE]'`, and categorical `itemLabel`/`notes`. Retains only non-identifying structural audit metrics under TTL expiry; `getNeedProfileById` / `listNeedProfiles` reject erased/anonymized data with `404`.
5. **Operational Isolation & Deferred JWT Boundary:** Both collections reside solely in `tholan_operational` with zero writes to `janaswara_analytical`. Real JWT RBAC and citizen identity issuance remain deferred; all `/api/v1/citizens` endpoints fail closed (`401`) for anonymous callers, enforce `CITIZEN` ownership and `subjectKey` checks, and reject test-auth injection in `NODE_ENV=production`.
