# JANASWARA Aggregation (`janaswara/aggregation/`)

**Status:** Planned

## Responsibility
MongoDB Aggregation Pipeline and **plain JavaScript (ES Modules)** batch worker operating solely on the isolated `janaswara_analytical` database for consented, pseudonymised residual-need records:
- Enforces small-group suppression ($k$-anonymity threshold) before any summary leaves the analytical store.
- Aggregates recurring unmet need components across coarsened geographic and demographic dimensions.

