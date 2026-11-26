# Privacy, Consent & Responsible AI

Privacy and responsible AI are foundational architectural constraints—not post-hoc features.

## 1. Dual Independent Consent

THOLAN enforces two strictly independent consent decisions:
1. **Consent 1 — Individual Assistance (THOLAN):** Required to process the citizen's conversation and provide scheme guidance.
2. **Consent 2 — Collective Policy Analytics (JANASWARA):** Optional consent to contribute data-minimised, pseudonymised residual-need records to collective policy analysis.

**Invariant:** Declining Consent 2 **never** degrades or restricts a citizen's access to THOLAN assistance.

## 2. Data Minimisation & Pseudonymisation

When Consent 2 is granted, records pass through a strict **Minimisation & Pseudonymisation Gateway** before entering the JANASWARA analytical store:
- Direct identifiers (names, phone numbers, exact addresses, ID numbers, raw chat transcripts) are **stripped**.
- Quasi-identifiers (e.g., location, income) are **coarsened** (e.g., district/block level, income brackets).
- Records are assigned a non-reversible **pseudonymous analytical ID**.
- Operational and analytical databases remain **physically/logically separated**.

## 3. Small-Group Suppression ($k$-Anonymity)

JANASWARA suppresses demographic or geographic slices that fall below a minimum group threshold ($k$) to prevent re-identification of vulnerable citizens or small communities.

## 4. Epistemic Honesty & Human Oversight

- **Fact Provenance:** The system explicitly distinguishes `confirmed`, `citizen_reported`, `inferred`, and `unknown` attributes, never presenting AI inferences as verified facts.
- **No Automated Decisions:** THOLAN never guarantees scheme approval; JANASWARA never enacts policy. All policy proposals are decision-support briefs for human experts and government authorities.
- **Synthetic Data Labelling:** All benchmark and test scenarios are explicitly labelled synthetic and never presented as real population statistics.

