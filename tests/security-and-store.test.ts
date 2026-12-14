import { describe, expect, it } from "vitest";
import { buildDeterministicBatchExplanation } from "@/lib/ai/fallback";
import { enforceAiRateLimit } from "@/lib/ai/rate-limit";
import { createSeedWorkspace } from "@/lib/data/seed";
import { generatePreCloseManifest } from "@/lib/domain/manifest";
import { reconcilePayrollBatch } from "@/lib/domain/reconciler";
import { applyRowDecision, applySignOff } from "@/lib/storage/local-store";
import { assertSafeOutboundUrl, isDisallowedIpAddress } from "@/lib/utils/security";

describe("Security: anti-SSRF outbound webhook guard", () => {
  it("blocks non-HTTPS, loopback, metadata, and RFC1918 private IPs", async () => {
    await expect(assertSafeOutboundUrl("http://hooks.slack.com/services/T0/B0/X")).rejects.toThrow(
      /HTTPS/i
    );
    await expect(assertSafeOutboundUrl("https://localhost/hook", { skipDnsLookup: true })).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://127.0.0.1/hook", { skipDnsLookup: true })).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://169.254.169.254/latest/meta-data/", { skipDnsLookup: true })).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://10.0.0.15/webhook", { skipDnsLookup: true })).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://192.168.1.20/webhook", { skipDnsLookup: true })).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://user:pass@hooks.slack.com/test", { skipDnsLookup: true })).rejects.toThrow();

    expect(isDisallowedIpAddress("::1")).toBe(true);
    expect(isDisallowedIpAddress("fe80::1")).toBe(true);
    expect(isDisallowedIpAddress("8.8.8.8")).toBe(false);
  });

  it("allows clean public HTTPS URLs", async () => {
    const url = await assertSafeOutboundUrl("https://hooks.slack.com/services/T000/B000/XXXX", {
      skipDnsLookup: true,
    });
    expect(url.hostname).toBe("hooks.slack.com");
  });
});

describe("Deterministic AI fallback explainer & rate limiter", () => {
  it("produces grounded Finance/HR narrative without external API keys", () => {
    const ws = createSeedWorkspace();
    const batch = ws.batches[0];
    const summary = reconcilePayrollBatch(batch, ws.rules);
    const brief = buildDeterministicBatchExplanation(batch, summary);

    expect(brief.provider).toBe("deterministic");
    expect(brief.executiveSummary).toContain("LOCKED");
    expect(brief.priorityActions.length).toBeGreaterThan(0);
    expect(brief.employeeExplanations.some((e) => e.employeeId === "EMP-1002")).toBe(true);
    expect(brief.hrClarificationDraft).toContain("EMP-1006");
  });

  it("enforces burst limit after 5 requests per hashed IP", async () => {
    const testIpHash = `test-ip-${Date.now()}`;
    for (let i = 0; i < 5; i++) {
      const res = await enforceAiRateLimit(testIpHash);
      expect(res.allowed).toBe(true);
    }
    const sixth = await enforceAiRateLimit(testIpHash);
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterSeconds).toBeGreaterThan(0);
  });
});

describe("Human gate decision validation & sign-off invalidation", () => {
  it("rejects exception approvals with missing/short justification and clears stale sign-offs on mutation", () => {
    const ws = createSeedWorkspace();
    const septId = ws.batches[0].id;

    expect(() =>
      applyRowDecision(ws, septId, {
        employeeId: "EMP-1002",
        status: "APPROVED_EXCEPTION",
        reviewerName: "Noah Van Dijk",
        reviewerRole: "FINANCE_CONTROLLER",
        reason: "ok",
      })
    ).toThrow(/at least 12 characters/i);

    // Cannot sign off locked September batch
    expect(() =>
      applySignOff(ws, septId, {
        role: "FINANCE_CONTROLLER",
        signerName: "Noah Van Dijk",
        notes: "Attempt early sign-off",
        manifestSha256: "0".repeat(64),
      })
    ).toThrow(/active blocker/i);

    // Clean August batch allows sign-off, and mutating a row clears sign-offs
    const augId = ws.batches[1].id;
    const mutatedAug = applyRowDecision(ws, augId, {
      employeeId: "EMP-1001",
      status: "HOLD_FROM_BATCH",
      reviewerName: "Ana Moldovan",
      reviewerRole: "HR_OPS",
      reason: "Hold row temporarily for verification",
    });
    expect(mutatedAug.batches[1].hrSignoff).toBeNull();
    expect(mutatedAug.batches[1].financeSignoff).toBeNull();
  });

  it("keeps manifest SHA-256 identical across HR Ops sign-off, Finance Controller sign-off, and final seal", async () => {
    const ws = createSeedWorkspace();
    const aug = ws.batches[1];
    const cleanAugWs = {
      ...ws,
      batches: ws.batches.map((b) =>
        b.id === aug.id
          ? { ...b, hrSignoff: null, financeSignoff: null, manifestSha256: null }
          : b
      ),
    };

    const s0 = reconcilePayrollBatch(cleanAugWs.batches[1], cleanAugWs.rules);
    const m0 = await generatePreCloseManifest(cleanAugWs.batches[1], s0, cleanAugWs.rules);

    const afterHr = applySignOff(cleanAugWs, aug.id, {
      role: "HR_OPS",
      signerName: "Ana Moldovan",
      notes: "HRIS verified",
      manifestSha256: m0.sha256,
    });
    const s1 = reconcilePayrollBatch(afterHr.batches[1], afterHr.rules);
    const m1 = await generatePreCloseManifest(afterHr.batches[1], s1, afterHr.rules);
    expect(m1.sha256).toBe(m0.sha256);

    const afterFin = applySignOff(afterHr, aug.id, {
      role: "FINANCE_CONTROLLER",
      signerName: "Noah Van Dijk",
      notes: "Treasury release approved",
      manifestSha256: m1.sha256,
    });
    const s2 = reconcilePayrollBatch(afterFin.batches[1], afterFin.rules);
    const m2 = await generatePreCloseManifest(afterFin.batches[1], s2, afterFin.rules);
    expect(m2.sha256).toBe(m0.sha256);
    expect(afterFin.batches[1].hrSignoff?.manifestSha256).toBe(m2.sha256);
    expect(afterFin.batches[1].financeSignoff?.manifestSha256).toBe(m2.sha256);
    expect(afterFin.batches[1].manifestSha256).toBe(m2.sha256);
  });
});
