# System Architecture

THOLAN employs a **Hybrid Neuro-Symbolic Architecture** that separates conversational language understanding from deterministic policy reasoning and privacy-preserving collective analytics.

## High-Level Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend (React + Bootstrap)"]
        UI1[Citizen Chat & Voice Interface<br/>Tamil / English]
        UI2[JANASWARA Policy Dashboard]
    end

    subgraph API["Backend Gateway (FastAPI)"]
        GW[REST API & Session Manager]
        CM[Dual Consent Manager<br/>C1: Assistance | C2: Analytics]
    end

    subgraph NeuroSymbolic["THOLAN Core (ai_engine/)"]
        NLU[Neural NLU<br/>Need & Fact Extraction + Provenance]
        DM[Dialogue Manager<br/>Follow-up Questions]
        RE[Deterministic Rule Engine<br/>3-Valued Logic: PASS/FAIL/UNKNOWN]
        IR[Scheme Interaction Resolver<br/>Exclusions, Stacking, Caps]
        RN[Residual-Need & Gap Engine]
        EXP[Grounded Explanation Generator]
    end

    subgraph KB["Verified Knowledge Base (knowledge_base/)"]
        SCH[(Verified Scheme Rules<br/>GO Refs & URLs)]
    end

    subgraph Analytics["JANASWARA Engine (janaswara/)"]
        ANON[Minimisation & Pseudonymisation Gateway]
        ADB[(Isolated Analytical DB<br/>PostgreSQL)]
        AGG[Aggregation & k-Anonymity Suppression]
        POL[Evidence-Backed Proposal Generator]
    end

    UI1 <--> GW
    GW --> CM
    CM --> NLU --> DM --> RE
    RE <--> SCH
    RE --> IR --> RN --> EXP --> GW
    RN -->|Only if Consent 2 = True| ANON
    ANON --> ADB --> AGG --> POL --> UI2
    UI2 -.->|Human Expert Review| SCH
```

## Architectural Principles

1. **Neuro-Symbolic Separation:** LLMs handle language, ambiguity, and explanation; deterministic Python code handles all eligibility rules, benefit caps, exclusions, and residual-need math.
2. **Database Isolation:** Operational citizen sessions and JANASWARA analytical records reside in logically and structurally separated PostgreSQL stores.
3. **Auditability:** Every eligibility verdict and policy proposal traces back to exact rule predicates, scheme versions, and anonymised aggregate IDs.

