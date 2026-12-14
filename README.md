<p align="center">
  <img src="docs/images/logo.png?raw=true" alt="PayrollGuard Logo" width="130" style="border-radius: 24px;" />
</p>

<h1 align="center">PayrollGuard</h1>

<p align="center">
  Deterministic pre-close payroll variance auditor, IBAN collision detector, pro-rata validator, and Finance/HR disbursement gate.
</p>

<p align="center">
  <a href="https://payrollguard.vercel.app">Live Demo</a> &bull;
  <a href="docs/ARCHITECTURE.md">Architecture</a> &bull;
  <a href="docs/AUDIT_RULES.md">Audit Rules</a> &bull;
  <a href="docs/API.md">API Reference</a> &bull;
  <a href="LICENSE">MIT License</a>
</p>

<p align="center">
  <img src="docs/images/payrollguard_demo.gif?raw=true" alt="PayrollGuard End-to-End Walkthrough" width="860" />
</p>

## Overview

Before releasing monthly bank transfers on payday, Finance and HR teams compare current payroll exports against prior-month ledgers and spreadsheets of joiners, exits, unpaid leaves, overtime, and commissions. Manual spot checks often miss silent pro-rata omissions, duplicate IBANs across employee rows, or unapproved bonus spikes.

PayrollGuard runs seven deterministic integer-cent integrity rules across three input datasets (Current Payroll CSV, Prior Payroll CSV, and HR Lifecycle Events CSV), locks bank disbursement until every critical anomaly is either held or explicitly approved with an audit justification, and seals the payment-ready batch with an immutable Web Crypto `SHA-256` Pre-Close Release Manifest.

## Ecosystem Positioning (0% Overlap)

Across the 247 repositories in `B:\workgit`, PayrollGuard occupies the company-wide monthly payroll close gate with zero overlap against adjacent HR and Finance tools:

- `hr-autopilot`: handles individual employee onboarding, leave overlap checks, and single-employee offboarding liquidation.
- `shiftpilot`: builds weekly shift schedules, validates 11-hour daily rest rules, and ranks shift replacements by overtime cost.
- `expensepilot`: audits individual employee travel claims, per-diem allowances, and corporate receipt duplicates.
- `offerbench`: governs compensation bands, pay compression checks, and gross-to-net candidate offer simulation.
- `reconcileai`: runs 3-way accounts payable matching across supplier purchase orders, goods receipts, and vendor invoices.
- `payrollguard`: reconciles the full monthly company payroll close ledger against prior-month payouts and HR events before bank release, locking disbursement behind dual human sign-off and a cryptographic `SHA-256` manifest.

## Key Capabilities

1. **Pre-Close Release Gate (`/`):** Slim release gate banner displaying live `SHA-256` digest and lock state, paired with a master-detail anomaly workbench for critical variances and duplicate IBAN collisions, quick unresolved blocker navigation, and an SSRF-safe audit outbox.
2. **7-Rule Deterministic Ledger Engine (`/audit`):** Integer-cent arithmetic (`Math.round(amount * 100)`) checking unexplained net/gross variance, duplicate normalized IBANs, mid-month pro-rata math, unpaid leave deductions, terminated employees still active in batch, missing tax IDs, invalid IBAN mod-97 checksums, gross component mismatches, duplicate employee IDs, and OTE commission/overtime spikes.
3. **Configurable Audit Rules (`/rules`):** Adjust net variance thresholds, reconciliation and pro-rata cent tolerances, OTE commission cap multiplier, auto or fixed period business days, public holidays, FX normalization rates to EUR, and default IBAN masking.
4. **Dual Sign-Off and Payment Exports (`/signoff`):** Requires both HR Ops Verification and Finance Controller Release against the same immutable `SHA-256` digest after all blockers are resolved, then exports injection-safe payment-ready CSV, JSON manifest, Markdown audit pack, and A4 printable Sign-Off Report.
5. **AI Batch Explainer with Deterministic Fallback (`/api/ai/explain-batch`):** Supports Gemini, OpenAI, Anthropic, ephemeral BYOK, and a deterministic root-cause explainer with Zod schema validation and IP/global rate limits.
6. **Security Guardrails:** RFC-4180 CSV parser (`<= 5 MB`, `<= 2,000` rows, European and international number formats), formula-injection neutralization on CSV exports, masked IBAN display mode, anti-SSRF webhook validation, server-side sign-off integrity checks on `PUT /api/workspace`, and isolated Supabase Postgres persistence (`payrollguard_*` tables with RLS).

## Screenshots

| Command Center (`/`) | Reconciliation Workbench (`/audit`) |
| :---: | :---: |
| <img src="docs/images/command-center.png?raw=true" alt="PayrollGuard Command Center" width="430" /> | <img src="docs/images/workbench-audit.png?raw=true" alt="PayrollGuard Reconciliation Workbench" width="430" /> |

| Audit Rules (`/rules`) | Dual Sign-Off & A4 Report (`/signoff`) |
| :---: | :---: |
| <img src="docs/images/rules-config.png?raw=true" alt="PayrollGuard Audit Rules" width="430" /> | <img src="docs/images/signoff-manifest.png?raw=true" alt="PayrollGuard Dual Sign-Off" width="430" /> |

<p align="center">
  <img src="docs/images/mobile-command.png?raw=true" alt="PayrollGuard Mobile View" width="280" />
</p>

## Architecture and Documentation

- [Master Plan](MASTER_PLAN.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Audit Rules Reference](docs/AUDIT_RULES.md)
- [API Reference](docs/API.md)
- [Supabase Schema](docs/supabase_schema.sql)

## Tech Stack

- Framework: Next.js 16 App Router, React 19, TypeScript
- Styling: Tailwind CSS v4, IBM Plex Sans, IBM Plex Mono (`tabular-nums`)
- Validation: Zod
- Persistence: Supabase Postgres (RLS secret-gated REST API) with `localStorage` fallback
- Testing: Vitest

## Local Development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Run tests, typecheck, lint, and production build:

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## License

MIT License. See [LICENSE](LICENSE).
