# `payrollguard`: Architecture, Engineering and Vercel Deployment Master Plan

> Deterministic pre-close payroll variance auditor, pro-rata validator, and Finance/HR disbursement gate.
> Target positioning: Applied AI Engineer, FinTech and HR Automation Architect, Senior Full-Stack Engineer.
> Ecosystem synergy: Complements `hr-autopilot` (single exit liquidation), `shiftpilot` (shift scheduling), `expensepilot` (expense receipts), `offerbench` (compensation bands and offers), and `reconcileai` (vendor PO/invoice matching) by auditing the full monthly payroll batch before bank disbursement (0% overlap).

## 1. Executive Summary and Strategic Positioning

### 1.1 Real-World Business Problem
Before triggering bank transfers on payday, HR and Finance teams manually spot-check Excel payroll exports against spreadsheets of new hires, mid-month terminations, unpaid leaves, overtime, and sales commissions. Manual spot checks miss high-severity errors:
1. Silent pro-rata or unpaid-leave omissions: a departing or newly hired employee accidentally receives a full month of salary, or approved unpaid leave is never deducted.
2. Unexplained net-pay spikes and duplicate IBANs: typos in bonus cells (`15,000` instead of `1,500`) or accidental copy-pasted bank IBANs across two employee rows pass straight to SEPA or bank payment files.
3. Commission and tax-code drift: variable payouts exceed quota caps or rows ship with missing fiscal IDs, forcing costly off-cycle payroll corrections and tax filings.

### 1.2 Ecosystem Audit Across `B:\workgit` (0% Overlap)
An audit of the 247 project directories in `B:\workgit` confirms zero functional duplication with adjacent HR, Finance, and operations repositories:
- `hr-autopilot`: handles individual employee onboarding, leave overlap checks, and single-employee offboarding liquidation (`monthlySalary / 21.75`).
- `shiftpilot`: generates weekly shift schedules, enforces 11-hour daily rest and weekly hour caps, and ranks shift replacements by overtime cost.
- `expensepilot`: audits individual employee travel claims, per-diem allowances, and corporate receipt duplicates.
- `offerbench`: governs compensation bands, pay compression checks, and gross-to-net candidate offer simulation.
- `reconcileai`: performs 3-way matching on supplier Purchase Orders, Goods Receipt Notes, and Supplier Invoices.
- `payrollguard` (this project): audits the company-wide monthly payroll close batch prior to bank release. It reconciles `Current Payroll Ledger` against `Prior Month Final Ledger`, `HR Lifecycle Events CSV`, and `Commission Inputs` using integer-cent arithmetic (zero LLM math), separates hard `BLOCKER` anomalies from `WARNING` flags, generates Finance and HR explanations through an AI explainer with a deterministic fallback, and emits a `SHA-256` verified Pre-Close Sign-Off Manifest.

### 1.3 Portfolio and GitHub Positioning
- GitHub metadata coupling (12 topics across 4 dimensions):
  - Primary Domain: `payroll-audit`, `fintech-automation`, `hr-tech`, `finance-ops`
  - Protocols / Formats: `csv-reconciliation`, `sha256-manifest`, `json-schema`
  - Engineering Patterns: `deterministic-auditing`, `human-in-the-loop`, `anomaly-detection`
  - Stack / Category: `nextjs`, `typescript`, `supabase`
- Core demonstration flow: Upload Current Payroll, Prior Payroll, and HR Events CSVs (or run the realistic multi-department monthly close batch), inspect blocked ghost terminated rows, duplicate IBAN collisions, unexplained bonus spikes, and pro-rata mismatches, then resolve each `BLOCKER` via Hold or justified Exception Approval to unlock the `SHA-256` Clean Release Manifest.

## 2. System Architecture

```text
+-----------------------------------------------------------------------+
|       Batch Intake Layer (Current CSV + Prior CSV + HR Events)        |
|   RFC-4180 CSV Upload (<= 5 MB, max 2,000 rows) or Realistic Seed      |
+-----------------------------------------------------------------------+
                                   |
                                   v
+-----------------------------------------------------------------------+
|       Deterministic 7-Rule Payroll Variance & Integrity Engine        |
|                                                                       |
|  1. Net/Gross Variance (>15% without HR event)  -> BLOCKER            |
|  2. Duplicate Normalized IBAN Across Employees  -> BLOCKER            |
|  3. Pro-Rata Join/Exit Formula Drift (>0.50)    -> BLOCKER            |
|  4. Approved Unpaid Leave Not Deducted          -> BLOCKER            |
|  5. Terminated Employee Active in Batch         -> BLOCKER            |
|  6. Missing Tax ID / Invalid IBAN / Net > Gross -> BLOCKER            |
|  7. Commission > 1.5x OTE Cap / Overtime Spike  -> WARNING            |
+-----------------------------------------------------------------------+
                                   |
                                   v
+-----------------------------------------------------------------------+
|          Dual AI Audit Explainer & Human Exception Workflow           |
|   - Gemini Server Key / BYOK + Deterministic Finance Explainer        |
|   - Explicit Exception Sign-Off ("Approve w/ Reason" or "Hold Row")   |
|   - SHA-256 Release Manifest + A4 Audit Report + Filtered Payment CSV |
+-----------------------------------------------------------------------+
```

## 3. Mathematical, Algorithmic and Domain Rules

### 3.1 Deterministic Variance and Reconciliation Formulas
All internal calculations use integer cents (`Math.round(amount * 100)`) to avoid floating-point drift. Multi-currency rows (`EUR`, `USD`, `GBP`, `RON`) keep their native currency for row-level reconciliation, while batch-wide KPI summaries normalize to EUR using configurable FX rates in `/rules`.

- **Rule 1 (`BLOCKER_UNEXPLAINED_VARIANCE`):**
  $$\Delta_{\text{net}} = \frac{|\text{Net}_{\text{curr}} - \text{Net}_{\text{prev}}|}{\max(1, \text{Net}_{\text{prev}})}$$
  - If an employee has no prior-month record and no `JOINER` HR event, emit `BLOCKER_UNEXPLAINED_VARIANCE` (unrecognized payee in batch).
  - If $\Delta_{\text{net}} > \text{varianceThreshold}$ (default `0.15`), check matching `HR_EVENT` rows (`PROMOTION`, `BONUS`, `JOINER`, `EXIT`, `UNPAID_LEAVE`, `COMMISSION`, `SALARY_ADJUSTMENT`). If no event reconciles the gross or net change within `reconciliationToleranceCents` (default `100` cents = `1.00`), emit `BLOCKER_UNEXPLAINED_VARIANCE`.
  - If currency changes between prior and current ledger without an explicit HR event, also block under Rule 1.
- **Rule 2 (`BLOCKER_DUPLICATE_IBAN`):**
  - Normalize IBANs via `raw.replace(/\s+/g, "").toUpperCase()`.
  - Group payable rows (`currentGrossCents > 0 || currentNetCents > 0`) by normalized IBAN. If more than one distinct `employeeId` shares the same IBAN, mark every colliding row with `BLOCKER_DUPLICATE_IBAN` and link the colliding employee IDs.
- **Rule 3 (`BLOCKER_PRORATA_MISMATCH`):**
  - For mid-month joiners (`hireDate` inside `[periodStart, periodEnd]`) or mid-month exits (`terminationDate` inside `[periodStart, periodEnd]`):
  - Calculate `workedBusinessDays` (Mon-Fri excluding configured holidays, or explicit CSV override) out of `periodBusinessDays`:
  $$\text{ExpectedBase} = \text{roundCents}\left(\text{ContractBase} \cdot \frac{\text{workedBusinessDays}}{\text{periodBusinessDays}}\right)$$
  - Emit `BLOCKER_PRORATA_MISMATCH` whenever $|\text{PaidBase} - \text{ExpectedBase}| > \text{prorataToleranceCents}$ (default `50` cents).
- **Rule 4 (`BLOCKER_MISSING_UNPAID_DEDUCTION`):**
  - For approved `UNPAID_LEAVE` events with $d_{\text{unpaid}} > 0$:
  $$\text{ExpectedDeduction} = \text{roundCents}\left(\text{ContractBase} \cdot \frac{d_{\text{unpaid}}}{\text{periodBusinessDays}}\right)$$
  - Compare `PaidBase` against `ExpectedBaseAfterWork - ExpectedDeduction`. Emit `BLOCKER_MISSING_UNPAID_DEDUCTION` if `PaidBase` exceeds the expected post-deduction base by more than `prorataToleranceCents`.
- **Rule 5 (`BLOCKER_TERMINATED_IN_BATCH`):**
  - Any employee with `terminationDate < periodStartDate` (or status `TERMINATED` before period start) who appears with `currentGrossCents > 0` or `currentNetCents > 0` triggers `BLOCKER_TERMINATED_IN_BATCH`.
- **Rule 6 (`BLOCKER_INVALID_TAX_OR_NET`):**
  - Missing or malformed `taxId` (empty or shorter than 5 alphanumeric characters).
  - `currentNetCents > currentGrossCents`, `currentNetCents < 0`, or `currentGrossCents < 0`.
  - Missing IBAN on a payable row, or invalid ISO 13616 IBAN format / mod-97 checksum failure.
- **Rule 7 (`WARNING_OTE_CAP_OR_OVERTIME`):**
  - `currentCommissionCents > oteCapMultiplier * oteCommissionQuotaCents` (default `1.5x`).
  - `currentOvertimeCents > overtimeSpikeMultiplier * contractBaseCents` (default `0.25x`) without a matching `OVERTIME` HR event.
  - Moderate unexplained net variance between `warningVarianceThreshold` (default `0.08`) and `varianceThreshold` (`0.15`).

### 3.2 Edge Cases Covered
- CSV parsing handles UTF-8 BOM, CRLF/LF endings, escaped double quotes (`""`), case-insensitive header aliases, formatted currency strings (`"12,450.00 EUR"`), and strict file limits (`<= 5 MB`, `<= 2,000` rows).
- CSV exports neutralize formula injection (`=`, `+`, `-`, `@`, tab, carriage return) by prefixing `'` before quoting.
- Any modification to ledger rows, audit thresholds, or row exception decisions automatically clears prior **HR Ops** and **Finance Controller** sign-offs so stale approvals cannot release an altered batch.
- Empty payable batches (`0` released rows after holds) remain blocked from final disbursement seal.

### 3.3 Cryptographic Pre-Close Manifest
- Only when **all `BLOCKER` anomalies** are either resolved (`HOLD_FROM_BATCH`) or explicitly overridden (`APPROVED_EXCEPTION` with justification `>= 12` characters, reviewer name, and reviewer role) and at least one payable row remains can dual sign-off seal the batch.
- Generates a deterministic Web Crypto `SHA-256` checksum over sorted canonical released payment rows (`employeeId`, `normalizedIban`, `currency`, `netCents`, `grossCents`, `decisionStatus`), held rows, exception overrides, and policy hash, downloadable as `.json`, filtered payment-ready `.csv`, `.md`/`.txt` audit pack, and A4 printable Sign-Off Audit Report.

### 3.4 Security and Validation Guardrails
- CSV uploads capped at `5 MB` and `2,000` rows per file; strict Zod schema validation on all API payloads.
- IBAN values support masked display mode (`MD24 **** **** 4419`) across UI screens while deterministic collision and mod-97 checks operate on canonical normalized IBANs.
- Supabase rate limiting (`payrollguard_rate_limits`: 5 AI narrative summary requests per 2 minutes, 25/day per hashed IP, 120/day global cap) with an automatic deterministic Finance root-cause explainer fallback.
- Anti-SSRF guard on outbound Slack `#finance-payroll` and custom Webhook notifications: enforces `https:`, blocks localhost/loopback/RFC1918/link-local/metadata IPs, verifies resolved DNS addresses, disables HTTP redirects, and applies a 5-second abort timeout.

## 4. Core Workflows, Human Gates and UI Routes

1. `/` (**Pre-Close Payroll Command Center**):
   - Opens with a slim **Pre-Close Release Gate Banner** displaying live Gate Status (`LOCKED`, `READY_FOR_DISBURSEMENT`, or `SEALED`), live `SHA-256` batch checksum with copy action, active blocker count, masked IBAN toggle, and scenario switcher.
   - Followed immediately by a **Master-Detail Anomaly Ledger Strip** listing critical blockers and duplicate IBAN collisions on the left and showing prior-vs-current cent math, HR event reconciliation, deterministic/AI diagnosis, and inline `Hold Row` / `Approve Exception` controls on the right.
   - Includes batch KPI strip (Total Gross/Net in EUR equivalent, Active Blockers, Warnings, Held/Released rows), Autopilot vs. Human Responsibility Matrix, Audit Trail, and SSRF-safe Outbox (`#finance-payroll`, HR clarification draft, Webhook POST).
2. `/audit` (**Batch Reconciliation & Anomaly Workbench**):
   - Clean CSV batch uploader (Current Payroll + Prior Payroll + HR Events) with downloadable sample templates and 1-click scenario loaders (`September Anomaly Batch`, `August Clean Close`, plus Reset to Clean Intake).
   - Filterable full-ledger table with rule status badges, delta breakdown, AI Batch Brief generator, and per-row Human Gate drawer.
3. `/rules` (**Audit Thresholds, Commission Caps & Tax Checks**):
   - Configure net variance blocker/warning thresholds, pro-rata tolerance (cents), OTE commission cap multiplier, overtime spike ratio, period business days, public holidays, FX normalization rates, and IBAN masking default.
4. `/signoff` (**Pre-Close Manifest, A4 Audit Report & Payment Export**):
   - Dual sign-off checklist (HR Ops Verification + Finance Controller Release), live `SHA-256` manifest inspector, A4 printable Pre-Close Audit Report, filtered payment-ready CSV, JSON manifest, and Markdown audit pack.

## 5. UX, Visual Design Identity, Accessibility and Persistence

- **Design Genre and Palette:** *Institutional Treasury Control Room* on cool banking slate (`#F8FAFC`) with Obsidian Navy (`#0F172A`), Cobalt Action (`#1D4ED8`), Ledger Green (`#047857`), Blocker Crimson (`#B91C1C`), and Warning Amber (`#B45309`).
- **Typography Pairing:** `IBM Plex Sans` for structured controls paired with `IBM Plex Mono` (`tabular-nums`) for every cent delta, IBAN, and `SHA-256` batch checksum.
- **Accessibility and Responsive Design:** English-only UI (`EN`), `white-space: nowrap; flex-shrink: 0` on all buttons, filter pills, and status badges, zero horizontal overflow across `320px` to `1920px`, keyboard focus rings, Escape/backdrop close on modals, and WCAG 2.1 AA contrast compliance.
- **Supabase Persistence:** Isolated `payrollguard_*` tables inside `testeazycode` (`testeazycode-apps` / `sudzuehzbxdtnhyhgrxn`) gated by `payrollguard_internal.verify_server_secret()`, with automatic `localStorage` fallback.

## 6. Directory Structure

```text
B:\workgit\payrollguard\
├── src/
│   ├── app/
│   │   ├── page.tsx                         # Pre-Close Payroll Command Center
│   │   ├── audit/page.tsx                   # CSV Intake, 7-Rule Variance Ledger & Overrides
│   │   ├── rules/page.tsx                   # Audit Thresholds & Commission Rules
│   │   ├── signoff/page.tsx                 # Dual Sign-Off, SHA-256 Manifest & Exports
│   │   └── api/
│   │       ├── health/route.ts
│   │       ├── workspace/route.ts
│   │       ├── webhooks/dispatch/route.ts
│   │       └── ai/
│   │           └── explain-batch/route.ts   # Narrative variance summary & employee drafts
│   ├── components/
│   │   ├── layout/                          # AppShell, SettingsModal
│   │   └── shared/                          # StatusBadge, ActionLoader, AuditOutbox, GateBanner
│   └── lib/
│       ├── ai/                              # client.ts, fallback.ts, rate-limit.ts
│       ├── domain/                          # reconciler.ts, iban.ts, manifest.ts, csv-parser.ts
│       ├── data/seed.ts                     # Realistic 16-employee payroll & HR event close
│       ├── storage/                         # types.ts, supabase-server.ts, local-store.ts, store.tsx
│       └── utils/                           # download.ts, security.ts
├── docs/
│   ├── ARCHITECTURE.md
│   ├── AUDIT_RULES.md
│   ├── API.md
│   ├── supabase_schema.sql
│   └── images/
├── tests/                                   # Vitest cents-math, IBAN, pro-rata, manifest tests
├── .env.example
├── LICENSE
├── package.json
├── README.md
└── MASTER_PLAN.md
```

## 7. Implementation and Verification Roadmap

1. **Phase 1: Deterministic Ledger Reconciler & IBAN/Manifest Engine (`src/lib/domain/`, `tests/`)**
   - Integer-cent variance rules, ISO 13616 IBAN mod-97 + collision detector, pro-rata and unpaid-leave reconciliation, RFC-4180 CSV parser/exporter, and Web Crypto `SHA-256` manifest generator with comprehensive unit tests.
2. **Phase 2: AI Explainer API, Security & Persistence (`src/lib/ai/`, `src/lib/storage/`, `src/app/api/`)**
   - `/api/ai/explain-batch` with Zod schema validation + deterministic fallback, rate limiting, anti-SSRF webhook dispatch, and isolated Supabase `payrollguard_*` schema.
3. **Phase 3: UI Pages, Exception Workflow & Exports (`src/app/`, `src/components/`)**
   - Institutional Treasury Control Room UI across `/`, `/audit`, `/rules`, and `/signoff`, with slim Pre-Close Gate Banner, Master-Detail Anomaly Strip, `ActionLoader`, toast notices, masked IBAN toggle, A4 audit report, and filtered payment CSV export.
4. **Phase 4: Audit, Accessibility & Deployment**
   - Pass `vitest run`, `tsc --noEmit`, `eslint .`, `next build`, Playwright viewport checks (`320px` to `1920px`), `accesslumens` (`0` Critical/Serious), live Vercel deploy, and `mtlg-portfolio-sync` (`In Development` registration).
