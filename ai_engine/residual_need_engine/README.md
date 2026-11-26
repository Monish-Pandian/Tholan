# Residual-Need Engine (`ai_engine/residual_need_engine/`)

**Status:** Planned

## Responsibility
Implements THOLAN's core research contribution:
- Normalises quantitative need units and computes $\text{Residual Need} = \max(0, \text{Required Need} - \text{Valid Effective Coverage})$.
- Assigns explicit categorical coverage states for non-monetary components (e.g., laptops).
- Separates **nominal coverage** from **actual access status** (missing documents, application status, unverified attributes) without invented friction percentages.
- Classifies unmet needs into the four diagnostic categories (`COVERAGE_GAP`, `EXCLUSION_GAP`, `ADEQUACY_GAP`, `ACCESS_FRICTION_GAP`) while recording the exact KB scope examined.

