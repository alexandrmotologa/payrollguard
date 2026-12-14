import { NextRequest, NextResponse } from "next/server";
import { createSeedWorkspace } from "@/lib/data/seed";
import { generatePreCloseManifest } from "@/lib/domain/manifest";
import { reconcilePayrollBatch } from "@/lib/domain/reconciler";
import {
  isSupabaseConfigured,
  loadWorkspaceFromSupabase,
  sanitizeWorkspaceId,
  saveWorkspaceToSupabase,
} from "@/lib/storage/supabase-server";
import { PayrollGuardWorkspaceSchema } from "@/lib/storage/types";

export async function GET(req: NextRequest) {
  const workspaceId = sanitizeWorkspaceId(req.nextUrl.searchParams.get("workspaceId"));

  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      workspace: createSeedWorkspace(),
      storage: "local",
      workspaceId,
    });
  }

  try {
    const workspace = await loadWorkspaceFromSupabase(workspaceId);
    return NextResponse.json({
      workspace,
      storage: "supabase",
      workspaceId,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Database unavailable";
    return NextResponse.json(
      {
        workspace: createSeedWorkspace(),
        storage: "local-fallback",
        warning: `Supabase unavailable (${detail}). Running in local session mode.`,
        workspaceId,
      },
      { status: 200 }
    );
  }
}

export async function PUT(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const record = body as { workspaceId?: string; workspace?: unknown };
  const workspaceId = sanitizeWorkspaceId(record?.workspaceId);
  const parsed = PayrollGuardWorkspaceSchema.safeParse(record?.workspace);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Workspace payload failed validation.",
        issues: parsed.error.issues.slice(0, 5),
      },
      { status: 400 }
    );
  }

  // Server-side integrity check: reject or disallow invalid sign-offs on locked batches
  for (const batch of parsed.data.batches) {
    const hasAnySignoff = Boolean(batch.hrSignoff || batch.financeSignoff || batch.manifestSha256);
    if (!hasAnySignoff) continue;

    const summary = reconcilePayrollBatch(batch, parsed.data.rules);
    if (summary.activeBlockersCount > 0 || summary.releasedCount === 0) {
      return NextResponse.json(
        {
          error: `Integrity error on batch '${batch.id}': sign-offs are disallowed while ${summary.activeBlockersCount} active blocker(s) remain or zero rows are released.`,
        },
        { status: 400 }
      );
    }

    const manifest = await generatePreCloseManifest(batch, summary, parsed.data.rules);
    if (
      (batch.hrSignoff && batch.hrSignoff.manifestSha256 !== manifest.sha256) ||
      (batch.financeSignoff && batch.financeSignoff.manifestSha256 !== manifest.sha256) ||
      (batch.manifestSha256 && batch.manifestSha256 !== manifest.sha256)
    ) {
      return NextResponse.json(
        {
          error: `Integrity error on batch '${batch.id}': sign-off SHA-256 digest does not match current canonical ledger.`,
        },
        { status: 400 }
      );
    }
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      workspace: parsed.data,
      storage: "local",
      workspaceId,
    });
  }

  try {
    const saved = await saveWorkspaceToSupabase(workspaceId, parsed.data);
    return NextResponse.json({
      workspace: saved,
      storage: "supabase",
      workspaceId,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Database write failed";
    return NextResponse.json(
      { error: `Failed to persist workspace: ${detail}` },
      { status: 500 }
    );
  }
}
