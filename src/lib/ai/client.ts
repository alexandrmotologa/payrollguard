import { z } from "zod";
import { formatMoneyFromCents } from "../domain/reconciler";
import type {
  AiBatchBrief,
  BatchReconciliationSummary,
  PayrollBatch,
} from "../storage/types";
import { buildDeterministicBatchExplanation } from "./fallback";

const LlmNarrativeOutputSchema = z.object({
  executiveSummary: z.string().min(20).max(1200),
  priorityActions: z.array(z.string().min(6).max(300)).min(1).max(8),
  employeeExplanations: z
    .array(
      z.object({
        employeeId: z.string().min(1).max(64),
        fullName: z.string().min(1).max(160),
        rootCause: z.string().min(6).max(500),
        recommendedAction: z.string().min(6).max(500),
      })
    )
    .max(30),
  hrClarificationDraft: z.string().min(15).max(3000),
  slackDigest: z.string().min(15).max(500),
});

export type RequestedAiProvider = "auto" | "gemini" | "openai" | "anthropic" | "deterministic";

export interface ExplainBatchOptions {
  providerOverride?: RequestedAiProvider;
  byokApiKey?: string;
}

function resolveProviderAndKey(options: ExplainBatchOptions): {
  provider: "gemini" | "openai" | "anthropic" | "deterministic";
  apiKey: string | null;
} {
  const envPref = (process.env.PAYROLLGUARD_AI_PROVIDER?.trim().toLowerCase() ?? "auto") as RequestedAiProvider;
  const preferred =
    options.providerOverride && options.providerOverride !== "auto"
      ? options.providerOverride
      : envPref;

  const byok = options.byokApiKey?.trim() || "";
  const geminiKey = preferred === "gemini" && byok ? byok : process.env.GEMINI_API_KEY?.trim() || "";
  const openaiKey = preferred === "openai" && byok ? byok : process.env.OPENAI_API_KEY?.trim() || "";
  const anthropicKey =
    preferred === "anthropic" && byok ? byok : process.env.ANTHROPIC_API_KEY?.trim() || "";

  if (preferred === "deterministic") return { provider: "deterministic", apiKey: null };
  if (preferred === "gemini") return geminiKey ? { provider: "gemini", apiKey: geminiKey } : { provider: "deterministic", apiKey: null };
  if (preferred === "openai") return openaiKey ? { provider: "openai", apiKey: openaiKey } : { provider: "deterministic", apiKey: null };
  if (preferred === "anthropic") return anthropicKey ? { provider: "anthropic", apiKey: anthropicKey } : { provider: "deterministic", apiKey: null };

  // Auto order: Gemini -> OpenAI -> Anthropic -> Deterministic
  if (geminiKey || (byok && byok.startsWith("AIza"))) {
    return { provider: "gemini", apiKey: byok.startsWith("AIza") ? byok : geminiKey };
  }
  if (openaiKey || (byok && byok.startsWith("sk-"))) {
    return { provider: "openai", apiKey: byok.startsWith("sk-") && !byok.startsWith("sk-ant-") ? byok : openaiKey };
  }
  if (anthropicKey || (byok && byok.startsWith("sk-ant-"))) {
    return { provider: "anthropic", apiKey: byok.startsWith("sk-ant-") ? byok : anthropicKey };
  }
  return { provider: "deterministic", apiKey: null };
}

function buildPromptContext(batch: PayrollBatch, summary: BatchReconciliationSummary): string {
  const flagged = summary.rows
    .filter((r) => r.findings.length > 0)
    .slice(0, 20)
    .map((r) => ({
      employeeId: r.employeeId,
      fullName: r.fullName,
      department: r.department,
      currency: r.currency,
      priorNet: r.prior ? formatMoneyFromCents(r.prior.netCents, r.prior.currency) : "NONE",
      currentGross: formatMoneyFromCents(r.current.grossCents, r.currency),
      currentNet: formatMoneyFromCents(r.current.netCents, r.currency),
      maskedIban: r.iban.masked,
      disposition: r.releaseDisposition,
      findings: r.findings.map((f) => `${f.severity}:${f.ruleCode}:${f.detail}`),
    }));

  return JSON.stringify(
    {
      batchName: batch.name,
      periodLabel: batch.periodLabel,
      gateStatus: summary.gateStatus,
      totalEmployees: summary.totalEmployees,
      activeBlockersCount: summary.activeBlockersCount,
      duplicateIbanGroupCount: summary.duplicateIbanGroupCount,
      totalNetEur: formatMoneyFromCents(summary.totalNetEurCents, "EUR"),
      releasedNetEur: formatMoneyFromCents(summary.releasedNetEurCents, "EUR"),
      flaggedRows: flagged,
    },
    null,
    2
  );
}

const SYSTEM_INSTRUCTION =
  "You are a senior Finance Controller and Payroll Auditor. Given strictly verified deterministic reconciliation metrics, return ONLY valid JSON matching the schema with keys: executiveSummary, priorityActions (array of strings), employeeExplanations (array of {employeeId, fullName, rootCause, recommendedAction}), hrClarificationDraft, slackDigest. Never invent numbers, never alter currency figures, and use plain factual prose without em-dashes.";

function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

async function callGemini(apiKey: string, prompt: string): Promise<{ text: string; model: string }> {
  const model = "gemini-2.5-flash";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Empty Gemini response");
  return { text, model };
}

async function callOpenAi(apiKey: string, prompt: string): Promise<{ text: string; model: string }> {
  const model = "gpt-4o-mini";
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_INSTRUCTION },
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`OpenAI HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error("Empty OpenAI response");
  return { text, model };
}

async function callAnthropic(apiKey: string, prompt: string): Promise<{ text: string; model: string }> {
  const model = "claude-3-5-haiku-latest";
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 1500,
      temperature: 0.1,
      system: SYSTEM_INSTRUCTION,
      messages: [{ role: "user", content: prompt }],
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`Anthropic HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    content?: Array<{ text?: string }>;
  };
  const text = data.content?.[0]?.text;
  if (!text) throw new Error("Empty Anthropic response");
  return { text, model };
}

export async function generateBatchAuditBrief(
  batch: PayrollBatch,
  summary: BatchReconciliationSummary,
  options: ExplainBatchOptions = {}
): Promise<{ brief: AiBatchBrief; fallbackUsed: boolean; fallbackReason: string | null }> {
  const { provider, apiKey } = resolveProviderAndKey(options);
  if (provider === "deterministic" || !apiKey) {
    return {
      brief: buildDeterministicBatchExplanation(batch, summary),
      fallbackUsed: false,
      fallbackReason: null,
    };
  }

  const prompt = `Analyze this deterministic pre-close payroll audit payload and explain the blockers and actions:\n${buildPromptContext(batch, summary)}`;

  try {
    let raw: { text: string; model: string };
    if (provider === "gemini") {
      raw = await callGemini(apiKey, prompt);
    } else if (provider === "openai") {
      raw = await callOpenAi(apiKey, prompt);
    } else {
      raw = await callAnthropic(apiKey, prompt);
    }

    const parsedJson = extractJsonObject(raw.text);
    const validated = LlmNarrativeOutputSchema.parse(parsedJson);

    return {
      brief: {
        batchId: batch.id,
        generatedAt: new Date().toISOString(),
        provider,
        model: raw.model,
        ...validated,
      },
      fallbackUsed: false,
      fallbackReason: null,
    };
  } catch (err) {
    const fallback = buildDeterministicBatchExplanation(batch, summary);
    const reason = err instanceof Error ? err.message : "LLM provider call failed";
    return {
      brief: fallback,
      fallbackUsed: true,
      fallbackReason: reason,
    };
  }
}

export function getAvailableAiCapabilities(): {
  hasServerGemini: boolean;
  hasServerOpenAi: boolean;
  hasServerAnthropic: boolean;
  defaultMode: string;
} {
  const hasServerGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasServerOpenAi = Boolean(process.env.OPENAI_API_KEY?.trim());
  const hasServerAnthropic = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const defaultMode = hasServerGemini
    ? "gemini"
    : hasServerOpenAi
      ? "openai"
      : hasServerAnthropic
        ? "anthropic"
        : "deterministic";
  return {
    hasServerGemini,
    hasServerOpenAi,
    hasServerAnthropic,
    defaultMode,
  };
}
