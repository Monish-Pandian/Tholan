# Technical Design

## 1. Technology Stack

- **Frontend:** React.js + Bootstrap (accessible, responsive bilingual UI for Tamil and English).
- **Backend:** Python + FastAPI (typed REST endpoints, Pydantic v2 validation).
- **Databases:** PostgreSQL (operational store + isolated analytical store).
- **AI/ML:** LLM with structured JSON outputs for need/attribute extraction and explanation; deterministic Python rule engine; Pandas for JANASWARA aggregation.

## 2. Core Data Contracts (Planned)

### `NeedComponent`
Represents a single decomposed citizen need:
- `component_type`: `tuition_fee | hostel_living | stipend_allowance | academic_hardware | commute_transport | exam_coaching_fee`
- `unit`: e.g., `INR_PER_YEAR`, `INR_PER_MONTH`, `DEVICE_COUNT`
- `requested_magnitude`: numeric or categorical value
- `urgency`: `low | medium | high | critical`
- `conditions`: contextual constraints (e.g., `government_college`, `hosteller`)

### `CitizenAttribute` (Epistemic Provenance)
Every attribute used in eligibility evaluation carries an explicit provenance tag:
- `confirmed`: Verified via user confirmation or official document status.
- `citizen_reported`: Stated by the citizen in conversation.
- `inferred`: Suggested by NLU (treated as `UNKNOWN` by the rule engine until confirmed).
- `unknown`: Not yet provided.

### `ResidualNeedResult`
Tracks **nominal coverage** separately from **actual access status**:
- `required_need`: normalised quantitative or categorical demand
- `valid_effective_coverage`: non-overlapping coverage after interaction resolution
- `residual_need`: $\max(0, \text{required} - \text{effective coverage})$ or categorical state
- `nominal_vs_actual`: tracks missing documents, application status, and unverified attributes without invented friction percentages
- `diagnostic_gaps`: list of applicable categories (`COVERAGE_GAP`, `EXCLUSION_GAP`, `ADEQUACY_GAP`, `ACCESS_FRICTION_GAP`)
- `kb_scope_examined`: exact version and list of schemes evaluated

## 3. Multi-Scheme Interaction Resolution

Schemes are modelled declaratively with:
- `mutually_exclusive_with`: schemes that cannot be claimed together.
- `stacking_group` / `annual_cap_group`: shared ceiling constraints.
- `purpose_restriction`: which `NeedComponent` types the benefit may offset.
- `academic_year_validity` & `payment_conditions`.

The resolver selects valid non-overlapping combinations without double-counting benefits.

