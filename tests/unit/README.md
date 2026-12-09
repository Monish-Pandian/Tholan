# Unit Tests (`tests/unit/`)

**Status:** Active (Phase 1 Foundation, Phase 2 Stage 1 & Phase 2 Stage 2 Suites Implemented)

## Suites
- [backend.foundation.test.js](backend.foundation.test.js): Zod env & request validation, credential-redacting logger, Express health/404/error/security headers, and dual MongoDB connections.
- [stage1.knowledge_base.test.js](stage1.knowledge_base.test.js): `NeedComponent` vocabulary & unit/period immutability, `Scheme`/`SchemeVersion` uniqueness, AST depth/operand/attribute-parity & Mongoose validation, `SchemeSource` `VERIFIED` immutability & controlled supersession, `PUBLISHED` immutability across all document/query update/replace/delete paths, curator vs. reviewer role separation & self-review rejection, `401`/`403` across all privileged routes, concurrent `v1` vs `v2` & publish-vs-update races, standalone pointer failure & reconciliation, injected replica-set transaction spy, and the 13-step synthetic acceptance scenario.
- [stage2.citizen_data.test.js](stage2.citizen_data.test.js): Universal `CitizenProfile` creation, canonical attribute dictionary compatibility, PII & invalid fact rejection, `provenance`/`verificationStatus` separation & conflict preservation, `assertionHistory` overflow (`10` cap), free-text PII heuristics, assessment-period rules across all 5 `periodType`s, `(periodType + periodCode)` coexistence & MongoDB unique indexes, extensible non-monetary unit vocabulary + Stage 1 compatibility + `Number.isSafeInteger` overflow bounds, privacy-safe erasure across `DRAFT`/`ACTIVE`/`SUPERSEDED`/`ARCHIVED` + retention TTL, unforgeable CSPRNG lifecycle capability guards, standalone supersession failure rollback + HTTP `reconcile-period`, fail-closed `401`/`403` `REGISTERED_LINKED` security, and injected replica-set transaction spy.

## Run
```powershell
cd backend
npm test
```
