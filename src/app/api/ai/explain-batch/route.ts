import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { generateBatchAuditBrief } from "@/lib/ai/client";
import { buildDeterministicBatchExplanation } from "@/lib/ai/fallback";
import { enforceAiRateLimit } from "@/lib/ai/rate-limit";
import { reconcilePayrollBatch } from "@/lib/domain/reconciler";
import { AuditRulesConfigSchema, PayrollBatchSchema } from "@/lib/storage/types";
import { extractClientIp, hashClientIp } from "@/lib/utils/security";

const ExplainBatchRequestSchema = z.object({
  batch: PayrollBatchSchema,
  rules: AuditRulesConfigSchema,
  provider: z
    .enum(["auto", "gemini", "openai", "anthropic", "deterministic"])
    .optional(),
  byokApiKey: z.string().trim().max(256).optional(),
});

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = ExplainBatchRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid batch explanation request.", issues: parsed.error.issues.slice(0, 5) },
      { status: 400 }
    );
  }

  const { batch, rules, provider, byokApiKey } = parsed.data;
  const summary = reconcilePayrollBatch(batch, rules);

  // Explicit deterministic request skips rate limit and external LLM calls
  if (provider === "deterministic") {
    const brief = buildDeterministicBatchExplanation(batch, summary);
    return NextResponse.json({
      brief,
      fallbackUsed: false,
      rateLimited: false,
    });
  }

  const hashedIp = hashClientIp(extractClientIp(req.headers));
  const rateDecision = await enforceAiRateLimit(hashedIp);

  if (!rateDecision.allowed) {
    const fallbackBrief = buildDeterministicBatchExplanation(batch, summary);
    return NextResponse.json(
      {
        brief: fallbackBrief,
        fallbackUsed: true,
        rateLimited: true,
        retryAfterSeconds: rateDecision.retryAfterSeconds,
        notice: rateDecision.reason,
      },
      {
        status: 200,
        headers: {
          "Retry-After": String(rateDecision.retryAfterSeconds),
        },
      }
    );
  }

  const result = await generateBatchAuditBrief(batch, summary, {
    providerOverride: provider,
    byokApiKey,
  });

  return NextResponse.json({
    brief: result.brief,
    fallbackUsed: result.fallbackUsed,
    fallbackReason: result.fallbackReason,
    rateLimited: false,
  });
}
