# Knowledge Base Schemas (`knowledge_base/schemas/`)

**Status:** Planned

## Responsibility
Defines the formal **Zod** and **Mongoose** (`$jsonSchema`) structures (with JSDoc typedefs) for:
- Student-welfare need component taxonomy (`tuition_fee`, `hostel_living`, `stipend_allowance`, `academic_hardware`, `commute_transport`, `exam_coaching_fee`) using integer INR/paise values.
- Deterministic eligibility rule ASTs and 3-valued Kleene logic operators.
- Multi-scheme interaction rules (exclusions, stacking groups, annual caps).
- Mandatory provenance metadata (GO reference, official URL, verification date, academic year, `schemaVersion`).

