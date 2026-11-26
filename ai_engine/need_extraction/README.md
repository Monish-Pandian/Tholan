# Need Extraction (`ai_engine/need_extraction/`)

**Status:** Planned

## Responsibility
Neural NLU module using structured LLM outputs to:
- Decompose citizen utterances (Tamil, English, or Tanglish) into typed `NeedComponent`s (`tuition_fee`, `hostel_living`, `stipend_allowance`, `academic_hardware`, `commute_transport`, `exam_coaching_fee`) with units, magnitudes, and urgency.
- Extract `CitizenAttribute`s with explicit provenance (`citizen_reported`, `inferred`, `unknown`).
- Generate context-aware follow-up questions to resolve `unknown` attributes required by candidate schemes.

