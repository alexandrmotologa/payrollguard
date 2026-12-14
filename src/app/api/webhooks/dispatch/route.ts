import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { assertSafeOutboundUrl } from "@/lib/utils/security";

const WebhookDispatchSchema = z.object({
  messageId: z.string().trim().min(1).max(80),
  channel: z.enum(["slack", "email", "webhook"]),
  recipient: z.string().trim().min(1).max(160),
  subject: z.string().trim().min(1).max(240),
  body: z.string().trim().min(1).max(4000),
  webhookUrl: z.string().trim().max(500).optional(),
});

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = WebhookDispatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid outbox dispatch payload.", issues: parsed.error.issues.slice(0, 5) },
      { status: 400 }
    );
  }

  const targetUrl =
    parsed.data.webhookUrl?.trim() ||
    process.env.PAYROLLGUARD_OUTBOX_WEBHOOK_URL?.trim() ||
    "";

  if (!targetUrl) {
    return NextResponse.json({
      dispatched: true,
      mode: "simulated-audit-outbox",
      messageId: parsed.data.messageId,
      detail:
        "No external webhook URL configured; recorded dispatch in audit outbox.",
    });
  }

  let safeUrl: URL;
  try {
    safeUrl = await assertSafeOutboundUrl(targetUrl);
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Disallowed webhook target.";
    return NextResponse.json({ error: reason }, { status: 400 });
  }

  try {
    const upstream = await fetch(safeUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "PayrollGuard-Webhook/1.0",
      },
      body: JSON.stringify({
        text: `*${parsed.data.subject}*\nChannel: ${parsed.data.recipient}\n${parsed.data.body}`,
        source: "payrollguard",
        channel: parsed.data.recipient,
        subject: parsed.data.subject,
        body: parsed.data.body,
        timestamp: new Date().toISOString(),
      }),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { error: `Webhook target responded with HTTP ${upstream.status}.` },
        { status: 502 }
      );
    }

    return NextResponse.json({
      dispatched: true,
      mode: "live-webhook",
      messageId: parsed.data.messageId,
      targetHost: safeUrl.hostname,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Webhook delivery failed.";
    return NextResponse.json({ error: reason }, { status: 502 });
  }
}
