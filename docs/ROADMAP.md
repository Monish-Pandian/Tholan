# Development Roadmap

## Phase 0: Architecture & Repository Initialization *(In Development)*
- Define complete THOLAN + JANASWARA neuro-symbolic architecture.
- Establish repository structure, governance, privacy specs, and module documentation.

## Phase 1: Verified Knowledge Base & Core Schemas *(Planned)*
- Research and verify 5–10 Tamil Nadu student welfare schemes from official government sources and GOs.
- Implement Pydantic schemas for `NeedComponent`, `CitizenAttribute`, `SchemeDefinition`, and `ResidualNeedResult`.

## Phase 2: Deterministic Symbolic Engine *(Planned)*
- Implement `eligibility_engine` (3-valued logic), `scheme_matching` (interaction/exclusion resolver), and `residual_need_engine` (quantitative/categorical calculation + 4-category gap diagnosis).
- Build comprehensive unit test suite.

## Phase 3: Synthetic Benchmark & Baseline Evaluation *(Planned)*
- Author 20 carefully designed synthetic test scenarios (later expanding to 50–100).
- Benchmark Keyword-only (A) vs. LLM-only (B) vs. Hybrid Neuro-Symbolic (C).

## Phase 4: Neural NLU & Bilingual Dialogue *(Planned)*
- Implement Tamil/English/Tanglish need extraction, provenance tagging, and multi-turn follow-up generation.

## Phase 5: Consent Gateway & JANASWARA Engine *(Planned)*
- Implement PostgreSQL operational/analytical separation, Consent 1/2 enforcement, small-group suppression, Pandas aggregation, and traceable policy proposal generation.

## Phase 6: Frontend & Voice Integration *(Planned)*
- Build React.js + Bootstrap citizen chat/voice UI and JANASWARA policy researcher dashboard.

