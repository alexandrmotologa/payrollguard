import { NextResponse } from "next/server";
import { getAvailableAiCapabilities } from "@/lib/ai/client";
import { isSupabaseConfigured } from "@/lib/storage/supabase-server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "payrollguard",
    storage: isSupabaseConfigured() ? "supabase" : "local",
    ai: getAvailableAiCapabilities(),
    timestamp: new Date().toISOString(),
  });
}
