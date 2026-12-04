# THOLAN

**THOLAN: An AI-Powered Citizen Assistance and Public Policy Innovation Platform**

> *"Every voice matters. Every need deserves an answer. Every insight can shape a better tomorrow."*

[![Status: Architecture & Planning](https://img.shields.io/badge/Status-Architecture%20%26%20Planning-blue.svg)](#14-development-roadmap)
[![Pilot Domain: Tamil Nadu Student Welfare](https://img.shields.io/badge/Pilot-Tamil%20Nadu%20Student%20Welfare-teal.svg)](#10-initial-pilot-student-welfare-in-tamil-nadu)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

---

## 1. Introduction

**THOLAN** is a civic-technology and AI research platform designed to bridge the gap between individual citizens seeking public support and policymakers working to improve social welfare delivery.

The platform integrates two distinct yet connected components into a single privacy-preserving system:

- **THOLAN** *(Individual Citizen Assistance)*: A bilingual (Tamil and English), text- and voice-capable conversational AI companion that helps citizens articulate their needs, discovers potentially applicable government schemes, evaluates eligibility deterministically against verified rules, and guides them through official application channels.
- **JANASWARA** *(Collective Intelligence & Policy Innovation)*: A consent-gated analytical engine that aggregates minimised, pseudonymised residual-need data across citizens to identify systemic welfare gaps, diagnose why needs remain unmet, and generate evidence-backed policy proposals for human review.

> [!NOTE]
> **Project Status:** THOLAN is currently in the **Architecture & Repository Initialization** phase. Core application modules are **Planned** and have not yet been implemented.

---

## 2. Problem Statement

Millions of eligible citizens fail to access government welfare programmes—not only because of lack of awareness, but due to fragmented eligibility rules, overlapping scheme restrictions, missing documentation, and language barriers. Conversely, governments and policy researchers lack structured, granular visibility into *what* citizens actually need versus *what* existing schemes cover, and *why* support falls short.

Generic chatbots, static portals, and survey tools fail to solve this dual problem:
- **Keyword search & generic LLMs** hallucinate eligibility, miss scheme interactions (mutual exclusions, benefit caps), and cannot be audited.
- **Standard grievance portals** count complaints without decomposing multi-dimensional needs or diagnosing structural policy gaps.

---

## 3. Vision & Objectives

1. **Accurate, Auditable Citizen Assistance:** Provide transparent, non-hallucinated eligibility assessments and application guidance in Tamil and English.
2. **Component-Level Need Accounting:** Decompose citizen requests into structured need components rather than treating them as flat text.
3. **Evidence-Backed Policy Innovation:** Transform consent-given, anonymised residual-need patterns into actionable, traceable policy insights via JANASWARA.
4. **Privacy-by-Design:** Strictly separate assistance consent from secondary analytical consent, ensuring citizens receive full THOLAN support even if they opt out of JANASWARA.

---

## 4. THOLAN — Individual Citizen Assistance

THOLAN serves as a trustworthy digital companion for individual citizens.

**Capabilities (Planned):**
- Natural multi-turn conversations in **Tamil and English** (including text and voice).
- Context-aware follow-up questions to resolve missing or unverified eligibility attributes.
- Decomposition of complex requests (e.g., *"I am studying B.Sc. I need help with tuition fees, hostel expenses, and a laptop"*) into discrete need components.
- Deterministic eligibility evaluation using verified government scheme rules, clearly distinguishing **satisfied conditions**, **missing conditions**, **unknown attributes**, and **unsupported needs**.
- Step-by-step guidance on required documents and official application portals—never guaranteeing government approval or inventing eligibility.

---

## 5. JANASWARA — Collective Intelligence & Policy Innovation

**JANASWARA** is the collective intelligence and policy-analysis engine inside THOLAN. It operates strictly on **data-minimised, pseudonymised records** from citizens who have provided separate, explicit consent for secondary analytical use.

**Capabilities (Planned):**
1. Identify recurring unmet citizen needs across demographics and geographies (with small-group suppression).
2. Analyse which existing verified schemes address—or fail to address—those needs.
3. Diagnose *why* needs remain unmet using four formal residual-gap categories.
4. Generate structured, traceable policy proposals across three intervention types:
   - **New government schemes** where no relevant provision exists in the verified knowledge base.
   - **Revisions to existing schemes** where eligibility thresholds, benefit caps, or coverage are insufficient.
   - **Implementation improvements** where schemes exist but citizens face documentation, digital, or disbursement friction.

AI-generated proposals are strictly decision-support recommendations for human experts and government authorities; AI never makes autonomous policy decisions.

---

## 6. How THOLAN and JANASWARA Work Together

```mermaid
flowchart LR
    C[Citizen<br/>Tamil / English] -->|Consent 1: Assistance| T[THOLAN<br/>Conversational NLU +<br/>Deterministic Symbolic Engine]
    T -->|Verified Guidance &<br/>Residual-Need Breakdown| C
    T -->|Consent 2: Optional<br/>Minimised & Pseudonymised| G{Privacy &<br/>Anonymisation Gateway}
    G -->|Stripped of PII +<br/>Coarsened Attributes| J[JANASWARA<br/>Collective Aggregation &<br/>Gap Diagnosis]
    J -->|Evidence-Backed<br/>Policy Proposals| H[Human Experts &<br/>Policymakers]
    H -.->|Verified Scheme Updates| KB[(Verified Scheme<br/>Knowledge Base)]
    KB --> T
    KB --> J
```

---

## 7. System Architecture Overview

THOLAN uses a **Hybrid Neuro-Symbolic Architecture** that separates language understanding from deterministic policy reasoning:

- **Neural Layer (LLM + NLP):** Handles Tamil/English conversational interaction, structured need extraction, missing-attribute follow-up questions, and grounded natural-language explanations.
- **Symbolic Layer (Deterministic JavaScript Engine):** Pure ES Module JavaScript executes auditable 3-valued eligibility rules, resolves multi-scheme interactions (exclusions, stacking, caps), computes integer-safe component-level residual need, and classifies diagnostic gaps.
- **JANASWARA Layer (Analytics & Policy Synthesis):** Isolated Node.js worker using MongoDB Aggregation Pipelines aggregates consented residual-need vectors, enforces $k$-anonymity / small-group suppression, and synthesises traceable policy proposals.

For detailed diagrams, data flows, and database schema specifications, see [System Architecture](docs/SYSTEM_ARCHITECTURE.md), [Data Flow](docs/DATA_FLOW.md), and [Phase 2 Database Schema](docs/PHASE_2_DATABASE_SCHEMA.md).

---

## 8. Main Technical Research Contribution

Our primary research contribution is **Component-Level Residual-Need Computation with Multi-Scheme Interaction Analysis**:

1. **Structured Need Taxonomy:** Citizen needs are decomposed into typed components (e.g., `tuition_fee`, `hostel_living`, `stipend_allowance`, `academic_hardware`, `commute_transport`, `exam_coaching_fee`) with defined units, magnitudes, urgency, and conditions.
2. **Multi-Scheme Interaction Analysis:** Before calculating coverage, the engine resolves eligibility, benefit limits, stacking rules, mutual exclusions, overlapping benefits, purpose restrictions, and academic-year validity—preventing double-counting.
3. **Residual-Need Computation:**
   - For quantitative components: $\text{Residual Need} = \max(0, \text{Required Need} - \text{Valid Effective Scheme Coverage})$
   - For categorical components (e.g., laptops): explicit categorical coverage states rather than arbitrary monetary subtraction.
   - Nominal coverage, actual access status, missing documents, and unverified attributes are tracked separately without invented friction percentages.
4. **Four-Category Residual-Gap Diagnosis:**
   - **Coverage Gap:** No relevant provision identified in the verified knowledge base scope.
   - **Exclusion Gap:** A relevant scheme exists, but the citizen is excluded by eligibility rules.
   - **Adequacy Gap:** The citizen qualifies, but the benefit amount/cap does not meet the actual need.
   - **Access / Friction Gap:** Support exists, but barriers (missing documents, procedural complexity, digital access, delayed disbursement) block access.

See [Research Novelty](docs/RESEARCH_NOVELTY.md) for the formal specification.

---

## 9. Initial Pilot: Student Welfare in Tamil Nadu

The initial pilot focuses on **Student Welfare in Tamil Nadu, India**, starting with 5–10 carefully verified schemes (such as *Pudhumai Penn*, *Tamil Pudhalvan*, *Post-Matric Scholarships*, and *First-Generation Graduate Fee Concession*).

Every scheme record in the knowledge base will include official names, department, deterministic eligibility conditions, benefit rules, required documents, interaction/exclusion rules, academic-year validity, official URLs, Government Order (GO) references, and last verification dates. No scheme criteria or GO references will ever be fabricated.

---

## 10. Technology Stack

| Layer | Planned Technologies |
| :--- | :--- |
| **Frontend** | React.js, Vite, Bootstrap (responsive, accessible bilingual UI) |
| **Backend** | Node.js, Express.js (plain JavaScript ES Modules), JWT, REST APIs |
| **Database & Validation** | MongoDB, Mongoose (isolated operational & analytical DBs), Zod |
| **AI / Rule Engines** | LLM APIs with structured JSON outputs, deterministic plain JS rule & residual-need engines |
| **Analytics** | MongoDB Aggregation Pipelines & Node.js batch worker (Python only if measurably required later) |

---

## 11. Privacy & Responsible AI Principles

- **Dual Independent Consent:** Consent for individual assistance (THOLAN) is strictly separate from optional consent for collective analysis (JANASWARA).
- **Data Minimisation & Pseudonymisation:** Identity data is separated from analytical records; small demographic/geographic groups are suppressed.
- **Epistemic Transparency:** Explicit separation between confirmed facts, citizen-reported information, AI inferences, and unknown attributes.
- **Zero Autonomous Policy Decisions:** AI never approves benefits or enacts policy; all outputs are auditable recommendations.

See [Privacy and Ethics](docs/PRIVACY_AND_ETHICS.md) for full details.

---

## 12. Research & Evaluation Plan

We will evaluate the system on an initial benchmark of **20 carefully designed synthetic scenarios** (scaling to 50–100), explicitly labelled as synthetic:

- **Baselines Compared:**
  - *(A)* Keyword-based scheme matching
  - *(B)* LLM-only scheme recommendation
  - *(C)* Hybrid LLM + deterministic rule engine + residual-need architecture (Ours)
- **Metrics:** Need extraction P/R/F1, scheme retrieval P/R, eligibility accuracy, false-positive eligibility rate, residual-need classification accuracy, component coverage error, evidence traceability score, and expert assessment of policy proposals.

---

## 13. Development Roadmap

| Phase | Milestone | Status |
| :--- | :--- | :--- |
| **Phase 0** | Architecture definition & repository initialization | **In Development** |
| **Phase 1** | Verified Tamil Nadu student welfare KB & Zod/Mongoose schemas | **Planned** |
| **Phase 2** | Deterministic rule engine, interaction resolver & residual-need engine | **Planned** |
| **Phase 3** | 20-scenario synthetic evaluation benchmark & baseline comparisons | **Planned** |
| **Phase 4** | Tamil/English neural NLU & multi-turn dialogue manager | **Planned** |
| **Phase 5** | Consent gateway & JANASWARA aggregation / policy proposal engine | **Planned** |
| **Phase 6** | React + Bootstrap frontend & voice interface integration | **Planned** |

See [Roadmap](docs/ROADMAP.md) for detailed milestones.

---

## 14. Future Scope

- Expansion beyond Student Welfare to healthcare, agriculture, MSMEs, and senior citizen welfare.
- Multi-state and central government scheme interoperability.
- Multilingual voice support across additional Indian languages.
- Longitudinal policy impact tracking once human-approved interventions are deployed.

---

## 15. Contributing

Contributions, research collaborations, and verified scheme documentation reviews are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before submitting issues or pull requests.

---

## 16. License & Acknowledgements

This project is licensed under the **MIT License** — see [LICENSE](LICENSE) for details.  
Built with a commitment to transparent, human-centred civic AI.

