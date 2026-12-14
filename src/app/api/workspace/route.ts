import { NextRequest, NextResponse } from "next/server";
import { createSeedWorkspace } from "@/lib/data/seed";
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
