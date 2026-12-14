import type {
  AuditRulesConfig,
  BatchReconciliationSummary,
  PayrollBatch,
} from "../storage/types";
import { formatMoneyFromCents } from "./reconciler";

/**
 * Immutable disbursement manifest payload.
 * Excludes mutable gateStatus and signoffs so HR Ops, Finance Controller,
 * and final CSV/JSON exports all reference the exact same SHA-256 digest.
 */
export interface PreCloseManifestPayload {
  schemaVersion: "payrollguard.manifest.v1";
  batchId: string;
  batchName: string;
  periodLabel: string;
  periodStartDate: string;
  periodEndDate: string;
  policyDigestInput: {
    varianceThreshold: number;
    reconciliationToleranceCents: number;
    prorataToleranceCents: number;
    oteCapMultiplier: number;
    periodBusinessDaysMode: "auto" | "fixed";
    periodBusinessDays: number;
    publicHolidays: string[];
  };
  releasedRows: Array<{
    employeeId: string;
    normalizedIban: string;
    currency: string;
    grossCents: number;
    netCents: number;
    disposition: "VERIFIED" | "APPROVED_EXCEPTION";
  }>;
  heldRows: Array<{
    employeeId: string;
    reason: string;
  }>;
  exceptionOverrides: Array<{
    employeeId: string;
    reviewerName: string;
    reviewerRole: string;
    reason: string;
    decidedAt: string;
  }>;
}

export interface ComputedManifest {
  sha256: string;
  payload: PreCloseManifestPayload;
  canonicalJson: string;
}

export function buildManifestPayload(
  batch: PayrollBatch,
  summary: BatchReconciliationSummary,
  rules: AuditRulesConfig
): PreCloseManifestPayload {
  const releasedRows = summary.rows
    .filter((r) => r.releaseDisposition === "RELEASED")
    .sort((a, b) => a.employeeId.localeCompare(b.employeeId))
    .map((r) => ({
      employeeId: r.employeeId,
      normalizedIban: r.iban.normalized,
      currency: r.currency,
      grossCents: r.current.grossCents,
      netCents: r.current.netCents,
      disposition:
        r.decision?.status === "APPROVED_EXCEPTION"
          ? ("APPROVED_EXCEPTION" as const)
          : ("VERIFIED" as const),
    }));

  const heldRows = summary.rows
    .filter((r) => r.releaseDisposition === "HELD")
    .sort((a, b) => a.employeeId.localeCompare(b.employeeId))
    .map((r) => ({
      employeeId: r.employeeId,
      reason: r.decision?.reason || "Held from payment batch",
    }));

  const exceptionOverrides = summary.rows
    .filter((r) => r.decision?.status === "APPROVED_EXCEPTION")
    .sort((a, b) => a.employeeId.localeCompare(b.employeeId))
    .map((r) => ({
      employeeId: r.employeeId,
      reviewerName: r.decision!.reviewerName,
      reviewerRole: r.decision!.reviewerRole,
      reason: r.decision!.reason,
      decidedAt: r.decision!.decidedAt,
    }));

  return {
    schemaVersion: "payrollguard.manifest.v1",
    batchId: batch.id,
    batchName: batch.name,
    periodLabel: batch.periodLabel,
    periodStartDate: batch.periodStartDate,
    periodEndDate: batch.periodEndDate,
    policyDigestInput: {
      varianceThreshold: rules.varianceThreshold,
      reconciliationToleranceCents: rules.reconciliationToleranceCents,
      prorataToleranceCents: rules.prorataToleranceCents,
      oteCapMultiplier: rules.oteCapMultiplier,
      periodBusinessDaysMode: rules.periodBusinessDaysMode,
      periodBusinessDays: summary.rows[0]?.periodBusinessDays ?? rules.periodBusinessDays,
      publicHolidays: [...rules.publicHolidays].sort(),
    },
    releasedRows,
    heldRows,
    exceptionOverrides,
  };
}

export async function computeSha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function generatePreCloseManifest(
  batch: PayrollBatch,
  summary: BatchReconciliationSummary,
  rules: AuditRulesConfig
): Promise<ComputedManifest> {
  const payload = buildManifestPayload(batch, summary, rules);
  const canonicalJson = JSON.stringify(payload);
  const sha256 = await computeSha256Hex(canonicalJson);
  return { sha256, payload, canonicalJson };
}

export function buildMarkdownAuditReport(
  batch: PayrollBatch,
  summary: BatchReconciliationSummary,
  sha256: string,
  maskIbans: boolean
): string {
  const lines: string[] = [
    `# PayrollGuard Pre-Close Audit Pack`,
    ``,
    `- Batch: ${batch.name} (${batch.id})`,
    `- Period: ${batch.periodLabel} (${batch.periodStartDate} to ${batch.periodEndDate})`,
    `- Gate Status: ${summary.gateStatus}`,
    `- SHA-256 Manifest Digest: \`${sha256}\``,
    `- Employees Audited: ${summary.totalEmployees}`,
    `- Released Rows: ${summary.releasedCount} (${formatMoneyFromCents(summary.releasedNetEurCents, "EUR")} eq.)`,
    `- Held Rows: ${summary.heldCount} (${formatMoneyFromCents(summary.heldNetEurCents, "EUR")} eq.)`,
    `- Active Blockers Remaining: ${summary.activeBlockersCount}`,
    ``,
    `## Dual Sign-Off Checklist`,
    `- HR Ops Verification: ${
      batch.hrSignoff
        ? `SIGNED by ${batch.hrSignoff.signerName} at ${batch.hrSignoff.signedAt} (Digest: ${batch.hrSignoff.manifestSha256.slice(0, 16)}...)`
        : "PENDING"
    }`,
    `- Finance Controller Release: ${
      batch.financeSignoff
        ? `SIGNED by ${batch.financeSignoff.signerName} at ${batch.financeSignoff.signedAt} (Digest: ${batch.financeSignoff.manifestSha256.slice(0, 16)}...)`
        : "PENDING"
    }`,
    ``,
    `## Flagged Anomalies & Decisions`,
  ];

  const flagged = summary.rows.filter((r) => r.findings.length > 0 || r.decision !== null);
  if (flagged.length === 0) {
    lines.push(`No anomalies detected. All ${summary.totalEmployees} rows passed deterministic verification.`);
  } else {
    for (const row of flagged) {
      const ibanShown = maskIbans ? row.iban.masked : row.iban.normalized;
      lines.push(
        `### ${row.employeeId} - ${row.fullName} (${row.department}) [${row.releaseDisposition}]`
      );
      lines.push(
        `- Net: ${formatMoneyFromCents(row.current.netCents, row.currency)} | Gross: ${formatMoneyFromCents(row.current.grossCents, row.currency)} | IBAN: ${ibanShown}`
      );
      for (const f of row.findings) {
        lines.push(`- [${f.severity}] ${f.ruleCode}: ${f.detail}`);
      }
      if (row.decision) {
        lines.push(
          `- Human Gate Decision: ${row.decision.status} by ${row.decision.reviewerName} (${row.decision.reviewerRole}) - "${row.decision.reason}"`
        );
      }
      lines.push(``);
    }
  }

  return lines.join("\n");
}
