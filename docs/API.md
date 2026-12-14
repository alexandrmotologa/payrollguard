# API Reference

## `GET /api/health`
Returns service readiness, storage mode (`supabase` or `local`), and configured AI provider capabilities without exposing secrets.

## `GET /api/workspace?workspaceId=<id>`
Loads the persisted PayrollGuard workspace state (active batch, rules, exception decisions, sign-offs, audit log, outbox). If no workspace exists in Supabase, seeds the default workspace and returns it.

## `PUT /api/workspace`
Persists updated workspace state for `workspaceId` after strict Zod validation and recomputes batch status invariants server-side.

## `POST /api/ai/explain-batch`
Generates a structured Finance and HR audit summary plus per-employee variance explanations and HR clarification email draft.
- Enforces Zod request and response schemas.
- Rate limited (`5` requests / 2 minutes, `25/day` per hashed IP, `120/day` global) via `payrollguard_rate_limits`.
- Supports server keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`), ephemeral BYOK header/body keys (never stored), and automatic deterministic fallback.

## `POST /api/webhooks/dispatch`
Dispatches an outbox message (`#finance-payroll` or ERP notification) to a user-provided webhook URL or configured `PAYROLLGUARD_OUTBOX_WEBHOOK_URL`.
- Enforces HTTPS-only URLs and rejects loopback, private RFC1918, link-local, metadata, and `.internal`/`.local` hostnames before and after DNS resolution.
- Disables redirects and enforces a 5-second timeout.
