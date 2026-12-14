import { createSeedWorkspace } from "../data/seed";
import {
  AuditEvent,
  AuditRulesConfig,
  OutboxMessage,
  PayrollBatch,
  PayrollGuardWorkspace,
  PayrollGuardWorkspaceSchema,
} from "./types";

export interface SupabaseServerConfig {
  url: string;
  apiKey: string;
  serverSecret: string;
}

export function getSupabaseConfig(): SupabaseServerConfig | null {
  const url = process.env.SUPABASE_URL?.trim();
  const apiKey = process.env.SUPABASE_API_KEY?.trim();
  const serverSecret = process.env.PAYROLLGUARD_SERVER_DB_SECRET?.trim();
  if (!url || !apiKey || !serverSecret) return null;
  return { url: url.replace(/\/$/, ""), apiKey, serverSecret };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig() !== null;
}

export function sanitizeWorkspaceId(raw?: string | null): string {
  const clean = (raw ?? "default").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  return clean || "default";
}

export async function sbFetch<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    throw new Error("Supabase server configuration is not available.");
  }

  const headers = new Headers(init.headers);
  headers.set("apikey", cfg.apiKey);
  headers.set("Authorization", `Bearer ${cfg.apiKey}`);
  headers.set("x-payrollguard-server-secret", cfg.serverSecret);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${cfg.url}/rest/v1/${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Supabase REST ${res.status}: ${errText.slice(0, 200)}`);
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

interface WorkspaceRow {
  id: string;
  version: number;
  active_batch_id: string;
  rules: AuditRulesConfig;
  mask_ibans: boolean;
}

interface BatchRow {
  workspace_id: string;
  id: string;
  name: string;
  period_label: string;
  period_start_date: string;
  period_end_date: string;
  scenario_kind: PayrollBatch["scenarioKind"];
  current_rows: PayrollBatch["currentRows"];
  prior_rows: PayrollBatch["priorRows"];
  hr_events: PayrollBatch["hrEvents"];
  decisions: PayrollBatch["decisions"];
  hr_signoff: PayrollBatch["hrSignoff"];
  finance_signoff: PayrollBatch["financeSignoff"];
  ai_brief: PayrollBatch["aiBrief"];
  manifest_sha256: string | null;
}

interface AuditLogRow {
  workspace_id: string;
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target_id: string | null;
  detail: string;
  sort_order: number;
}

interface OutboxRow {
  workspace_id: string;
  id: string;
  channel: OutboxMessage["channel"];
  recipient: string;
  subject: string;
  body: string;
  status: OutboxMessage["status"];
  created_at: string;
  dispatched_at: string | null;
}

export async function loadWorkspaceFromSupabase(
  workspaceId: string
): Promise<PayrollGuardWorkspace> {
  const id = sanitizeWorkspaceId(workspaceId);
  const wsRows = await sbFetch<WorkspaceRow[]>(
    `payrollguard_workspaces?id=eq.${encodeURIComponent(id)}&select=id,version,active_batch_id,rules,mask_ibans`
  );

  if (wsRows.length === 0) {
    const seed = createSeedWorkspace();
    await saveWorkspaceToSupabase(id, seed);
    return seed;
  }

  const ws = wsRows[0];
  const [batchRows, auditRows, outboxRows] = await Promise.all([
    sbFetch<BatchRow[]>(
      `payrollguard_batches?workspace_id=eq.${encodeURIComponent(id)}&select=*`
    ),
    sbFetch<AuditLogRow[]>(
      `payrollguard_audit_log?workspace_id=eq.${encodeURIComponent(id)}&order=sort_order.asc&select=*`
    ),
    sbFetch<OutboxRow[]>(
      `payrollguard_outbox?workspace_id=eq.${encodeURIComponent(id)}&order=created_at.desc&select=*`
    ),
  ]);

  if (batchRows.length === 0) {
    const seed = createSeedWorkspace();
    await saveWorkspaceToSupabase(id, seed);
    return seed;
  }

  const batches: PayrollBatch[] = batchRows.map((row) => ({
    id: row.id,
    name: row.name,
    periodLabel: row.period_label,
    periodStartDate: row.period_start_date,
    periodEndDate: row.period_end_date,
    scenarioKind: row.scenario_kind,
    currentRows: row.current_rows ?? [],
    priorRows: row.prior_rows ?? [],
    hrEvents: row.hr_events ?? [],
    decisions: row.decisions ?? {},
    hrSignoff: row.hr_signoff ?? null,
    financeSignoff: row.finance_signoff ?? null,
    aiBrief: row.ai_brief ?? null,
    manifestSha256: row.manifest_sha256 ?? null,
  }));

  const auditLog: AuditEvent[] = auditRows.map((row) => ({
    id: row.id,
    timestamp: row.timestamp,
    actor: row.actor,
    action: row.action,
    targetId: row.target_id,
    detail: row.detail,
  }));

  const outbox: OutboxMessage[] = outboxRows.map((row) => ({
    id: row.id,
    channel: row.channel,
    recipient: row.recipient,
    subject: row.subject,
    body: row.body,
    status: row.status,
    createdAt: row.created_at,
    dispatchedAt: row.dispatched_at,
  }));

  return PayrollGuardWorkspaceSchema.parse({
    version: ws.version,
    activeBatchId: ws.active_batch_id,
    rules: ws.rules,
    maskIbans: ws.mask_ibans,
    batches,
    auditLog,
    outbox,
  });
}

export async function saveWorkspaceToSupabase(
  workspaceId: string,
  rawWorkspace: PayrollGuardWorkspace
): Promise<PayrollGuardWorkspace> {
  const id = sanitizeWorkspaceId(workspaceId);
  const workspace = PayrollGuardWorkspaceSchema.parse(rawWorkspace);

  await sbFetch("payrollguard_workspaces", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({
      id,
      version: workspace.version,
      active_batch_id: workspace.activeBatchId,
      rules: workspace.rules,
      mask_ibans: workspace.maskIbans,
      updated_at: new Date().toISOString(),
    }),
  });

  // Replace child tables cleanly for deterministic consistency
  await Promise.all([
    sbFetch(`payrollguard_batches?workspace_id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
    sbFetch(`payrollguard_audit_log?workspace_id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
    sbFetch(`payrollguard_outbox?workspace_id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  ]);

  if (workspace.batches.length > 0) {
    await sbFetch("payrollguard_batches", {
      method: "POST",
      body: JSON.stringify(
        workspace.batches.map((b) => ({
          workspace_id: id,
          id: b.id,
          name: b.name,
          period_label: b.periodLabel,
          period_start_date: b.periodStartDate,
          period_end_date: b.periodEndDate,
          scenario_kind: b.scenarioKind,
          current_rows: b.currentRows,
          prior_rows: b.priorRows,
          hr_events: b.hrEvents,
          decisions: b.decisions,
          hr_signoff: b.hrSignoff,
          finance_signoff: b.financeSignoff,
          ai_brief: b.aiBrief,
          manifest_sha256: b.manifestSha256,
          updated_at: new Date().toISOString(),
        }))
      ),
    });
  }

  if (workspace.auditLog.length > 0) {
    await sbFetch("payrollguard_audit_log", {
      method: "POST",
      body: JSON.stringify(
        workspace.auditLog.map((a, idx) => ({
          workspace_id: id,
          id: a.id,
          timestamp: a.timestamp,
          actor: a.actor,
          action: a.action,
          target_id: a.targetId,
          detail: a.detail,
          sort_order: idx,
        }))
      ),
    });
  }

  if (workspace.outbox.length > 0) {
    await sbFetch("payrollguard_outbox", {
      method: "POST",
      body: JSON.stringify(
        workspace.outbox.map((m) => ({
          workspace_id: id,
          id: m.id,
          channel: m.channel,
          recipient: m.recipient,
          subject: m.subject,
          body: m.body,
          status: m.status,
          created_at: m.createdAt,
          dispatched_at: m.dispatchedAt,
        }))
      ),
    });
  }

  return workspace;
}
