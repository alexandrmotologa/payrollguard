# Architecture

## Overview

PayrollGuard is structured around three layers: a deterministic domain engine in `src/lib/domain/`, a server-enforced persistence and AI narrative layer in `src/lib/storage/` and `src/lib/ai/`, and an Institutional Treasury Control Room UI in `src/app/` and `src/components/`.

## Data Flow

1. **Intake (`src/lib/domain/csv-parser.ts`, `src/lib/data/seed.ts`):**
   - Accepts RFC-4180 CSV files (`Current Payroll`, `Prior Payroll`, `HR Events`) up to 5 MB and 2,000 rows per file, or loads curated realistic close batches (`September Anomaly Batch`, `August Clean Close`).
   - Normalizes monetary strings into integer cents (`Math.round(amount * 100)`) and preserves per-row currencies (`EUR`, `USD`, `GBP`, `RON`).

2. **Deterministic Reconciliation (`src/lib/domain/reconciler.ts`, `src/lib/domain/iban.ts`):**
   - Indexes prior-month rows and HR lifecycle events by `employeeId`.
   - Evaluates all 7 integrity rules per employee and computes cross-row normalized IBAN collisions.
   - Maps human exception decisions (`HOLD_FROM_BATCH`, `APPROVE_EXCEPTION`) to compute active blocker counts and release readiness.
   - Computes EUR-normalized batch totals alongside per-currency breakdowns.

3. **Cryptographic Release Manifest (`src/lib/domain/manifest.ts`):**
   - Serializes sorted payable rows, held rows, exception approvals, and policy configuration into a canonical JSON document.
   - Hashes the canonical payload using Web Crypto `SHA-256` (`crypto.subtle.digest`) in both browser and Node runtimes.
   - Any mutation to batch rows, rules, or row decisions invalidates prior HR Ops and Finance Controller sign-offs.

4. **AI Explainer and Persistence (`src/lib/ai/`, `src/lib/storage/`):**
   - `/api/ai/explain-batch` validates input with Zod, enforces per-IP and global rate limits (`payrollguard_rate_limits`), calls the configured LLM provider (or BYOK key) with strict JSON schema parsing, and falls back deterministically to `buildDeterministicBatchExplanation` when no key is available or an upstream call fails.
   - `/api/workspace` persists workspace state to Supabase Postgres (`payrollguard_*` tables protected by RLS and `payrollguard_internal.verify_server_secret()`), with client-side `localStorage` fallback when Supabase environment variables are absent.
   - `/api/webhooks/dispatch` sends Outbox payloads through `assertSafeOutboundUrl` to block private networks, loopback addresses, metadata endpoints, and non-HTTPS targets.
