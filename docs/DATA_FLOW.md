# Data Flow — THOLAN & JANASWARA

## 1. Individual Assistance Flow (THOLAN)

1. **Consent 1 Check:** Citizen initiates session and grants assistance consent.
2. **Conversational Input:** Citizen submits text or voice in Tamil or English.
3. **Structured Extraction:** Neural NLU extracts `NeedComponent`s and `CitizenAttribute`s with provenance tags (`citizen_reported`, `inferred`, `unknown`).
4. **Follow-up Loop:** If candidate schemes require `unknown` attributes, the Dialogue Manager asks targeted clarifying questions.
5. **Symbolic Evaluation:**
   - Rule Engine evaluates eligibility (`PASS` / `FAIL` / `UNKNOWN`).
   - Interaction Resolver resolves exclusions, stacking, and caps.
   - Residual-Need Engine computes component-level coverage, residual need, and diagnostic gap categories.
6. **Grounded Response:** Explanation layer renders a clear, bilingual summary of eligible schemes, missing documents, residual needs, and official application links.

## 2. Collective Intelligence Flow (JANASWARA)

```mermaid
sequenceDiagram
    participant C as Citizen
    participant T as THOLAN Engine
    participant G as Anonymisation Gateway
    participant J as JANASWARA Store
    participant P as Policy Engine

    C->>T: Session concludes (Residual-Need Result computed)
    alt Consent 2 == Granted
        T->>G: Emit session result
        G->>G: Strip PII, coarsen geo/demo, pseudonymise
        G->>J: Store minimised analytical record
        J->>P: Batch aggregation + k-anonymity suppression
        P->>P: Cluster unmet needs & diagnose systemic gaps
        P-->>P: Generate traceable policy proposal (Human Review)
    else Consent 2 == Declined
        T->>C: No analytical record emitted
    end
```

