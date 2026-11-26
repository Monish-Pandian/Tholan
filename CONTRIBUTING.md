# Contributing to THOLAN

Thank you for your interest in contributing to **THOLAN** and **JANASWARA**. Because this platform deals with citizen welfare and public policy analysis, we hold contributions to high standards of **correctness, traceability, and responsible AI**.

## Core Principles for Contributors

1. **Preserve the Dual Architecture:** Keep individual citizen assistance (**THOLAN**) and consent-based collective policy intelligence (**JANASWARA**) cleanly separated and equally respected.
2. **Never Fabricate Government Scheme Data:** Every scheme entry added to `knowledge_base/` must cite official government URLs, Government Order (GO) or guideline references, and a verification date.
3. **Keep Eligibility Deterministic:** Never move eligibility decisions or benefit calculations into LLM prompts. All eligibility logic must remain deterministic, auditable, and unit-tested.
4. **Respect Privacy & Consent:** Never introduce code that bypasses dual consent, logs PII into analytical stores, or weakens small-group suppression.
5. **Label Synthetic Data Clearly:** Any evaluation or test scenarios must be explicitly marked as synthetic and stored under `tests/scenarios/` or `research/evaluation/`.

## Workflow

1. Fork the repository and create a feature branch from `main` (e.g., `feat/kb-pudhumai-penn`, `docs/architecture-update`).
2. Follow the existing module structure and write clear docstrings and tests.
3. Ensure no secrets, `.env` files, or private datasets are staged.
4. Open a Pull Request using `.github/PULL_REQUEST_TEMPLATE.md` and link any related issue.

## Reporting Issues

- Use the **Bug Report** template for technical defects or rule-engine inaccuracies.
- Use the **Feature Request** template for new modules, evaluation metrics, or verified scheme additions.

