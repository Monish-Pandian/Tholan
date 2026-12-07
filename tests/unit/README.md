# Unit Tests (`tests/unit/`)

**Status:** Active (Phase 1 Foundation & Phase 2 Stage 1 Suites Implemented)

## Suites
- [backend.foundation.test.js](backend.foundation.test.js): Zod env & request validation, credential-redacting logger, Express health/404/error/security headers, and dual MongoDB connections.
- [stage1.knowledge_base.test.js](stage1.knowledge_base.test.js): `NeedComponent` vocabulary & unit/period immutability, `Scheme`/`SchemeVersion` uniqueness, AST depth/operand/attribute-parity & Mongoose validation, `SchemeSource` `VERIFIED` immutability & controlled supersession, `PUBLISHED` immutability across all document/query update/replace/delete paths, curator vs. reviewer role separation & self-review rejection, `401`/`403` across all privileged routes, concurrent `v1` vs `v2` & publish-vs-update races, standalone pointer failure & reconciliation, injected replica-set transaction spy, and the 13-step synthetic acceptance scenario.

## Run
```powershell
cd backend
npm test
```
