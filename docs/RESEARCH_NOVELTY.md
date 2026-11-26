# Research Novelty — Component-Level Residual-Need Computation

## 1. Core Contribution

The primary technical contribution of THOLAN + JANASWARA is **Component-Level Residual-Need Computation with Multi-Scheme Interaction Analysis**.

Instead of treating a citizen's query as an unstructured search string, the system models citizen welfare as a **multi-dimensional vector of typed need components** and evaluates how a coupled system of government schemes satisfies—or fails to satisfy—each component.

## 2. Mathematical & Analytical Formulation

### Quantitative Components
For a quantitative need component $c$ (e.g., `tuition_fee`, `hostel_living`):

$$\text{Residual Need}(c) = \max\left(0,\; \text{Required Need}(c) - \text{Valid Effective Coverage}(c)\right)$$

Where $\text{Valid Effective Coverage}(c)$ is computed **only after** resolving:
1. Deterministic eligibility (`PASS` vs `FAIL` vs `UNKNOWN`).
2. Benefit limits and annual/monthly caps (with canonical unit normalisation).
3. Mutual exclusions and scheme stacking rules.
4. Overlapping benefits (strictly no double-counting).
5. Purpose restrictions and academic-year validity.

### Categorical Components
For non-monetary components (e.g., `academic_hardware` such as a laptop), the system uses **explicit categorical coverage states** (e.g., `COVERED`, `PARTIALLY_COVERED`, `UNCOVERED`, `BLOCKED_ACCESS`, `UNKNOWN_ELIGIBILITY`) rather than arbitrary monetary subtraction.

### Separation of Nominal Coverage and Access Friction
The system never applies arbitrary "friction discount percentages" to monetary benefits. Nominal coverage, missing documents, application status, and unverified attributes are maintained as separate, auditable fields.

## 3. Four Residual-Need Diagnostic Categories

Every unmet or partially met component is diagnosed into one or more categories:

| Category | Definition |
| :--- | :--- |
| **1. COVERAGE GAP** | No relevant provision is identified in the verified scheme knowledge base scope. |
| **2. EXCLUSION GAP** | A relevant scheme exists, but the citizen or group is excluded by eligibility criteria. |
| **3. ADEQUACY GAP** | The citizen qualifies, but the available benefit cap/amount does not sufficiently cover the actual need. |
| **4. ACCESS / FRICTION GAP** | Support exists, but barriers (missing documents, procedural complexity, digital access, delayed disbursement) prevent access. |

*Note:* A `COVERAGE_GAP` reflects the **examined KB scope** and never claims that no government scheme exists anywhere outside the verified catalogue.

