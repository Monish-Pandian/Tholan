# Development Roadmap

## Phase 0: Architecture & Repository Initialization *(In Development)*
- Define complete THOLAN + JANASWARA neuro-symbolic architecture.
- Establish repository structure, governance, privacy specs, and module documentation.

## Phase 1: Verified Knowledge Base & Core Schemas *(Planned)*
- Research and verify 5–10 Tamil Nadu student welfare schemes from official government sources and GOs.
- Implement **Zod** and **Mongoose** schemas (with JSDoc typedefs) following the 5-stage sequence in [Phase 2 Database Schema](PHASE_2_DATABASE_SCHEMA.md), starting with Stage 1 foundation models (`NeedComponent`, `Scheme`, `SchemeVersion`, `SchemeSource`).

## Phase 2: Deterministic Symbolic Engine *(Planned)*
- Implement deterministic `eligibility_engine` (3-valued logic), `scheme_matching` (interaction/exclusion resolver), and `residual_need_engine` (integer-safe quantitative/categorical calculation + 4-category gap diagnosis) in plain JavaScript (ES Modules).
- Build comprehensive unit test suite (`node --test`).

## Phase 3: Synthetic Benchmark & Baseline Evaluation *(Planned)*
- Author 20 carefully designed synthetic test scenarios (later expanding to 50–100).
- Benchmark Keyword-only (A) vs. LLM-only (B) vs. Hybrid Neuro-Symbolic (C).

## Phase 4: Neural NLU & Bilingual Dialogue *(Planned)*
- Implement Tamil/English/Tanglish need extraction, provenance tagging, and multi-turn follow-up generation.

## Phase 5: Consent Gateway & JANASWARA Engine *(Planned)*
- Implement MongoDB operational/analytical database isolation (`tholan_operational` vs `janaswara_analytical`), Consent 1/2 ledger enforcement, small-group suppression ($k$-anonymity), MongoDB Aggregation Pipelines + Node.js worker, and traceable policy proposal generation.

## Phase 6: Frontend & Voice Integration *(Planned)*
- Build React.js + Bootstrap citizen chat/voice UI and JANASWARA policy researcher dashboard.

