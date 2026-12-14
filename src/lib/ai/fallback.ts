import { formatMoneyFromCents } from "../domain/reconciler";
import type {
  AiBatchBrief,
  BatchReconciliationSummary,
  PayrollBatch,
  ReconciledEmployeeResult,
} from "../storage/types";

function buildEmployeeAction(row: ReconciledEmployeeResult): {
  rootCause: string;
  recommendedAction: string;
} {
  const top = row.findings[0];
  if (!top) {
    return {
      rootCause: "Passed all 7 deterministic checks.",
      recommendedAction: "Include in bank release.",
    };
  }

  switch (top.ruleCode) {
    case "BLOCKER_TERMINATED_IN_BATCH":
      return {
        rootCause: `Active payroll row for employee terminated on ${row.current.terminationDate || "prior period"}.`,
        recommendedAction: "Hold Row From Payment unless an explicit severance settlement is confirmed.",
      };
    case "BLOCKER_DUPLICATE_IBAN":
      return {
        rootCause: `Normalized IBAN ${row.iban.masked} collides with ${top.collidingEmployeeIds?.join(", ") || "another employee"}.`,
        recommendedAction: "Hold duplicate recipient row and confirm verified bank mandate with HR Ops.",
      };
    case "BLOCKER_PRORATA_MISMATCH":
      return {
        rootCause: `Paid base (${formatMoneyFromCents(row.current.basePaidCents, row.currency)}) differs from expected ${row.workedBusinessDays}/${row.periodBusinessDays} day pro-rata (${row.expectedBaseCents !== null ? formatMoneyFromCents(row.expectedBaseCents, row.currency) : "N/A"}).`,
        recommendedAction: "Hold row for payroll correction or override with approved calculation memo.",
      };
    case "BLOCKER_MISSING_UNPAID_DEDUCTION":
      return {
        rootCause: `Approved unpaid leave deduction of ${formatMoneyFromCents(row.expectedUnpaidDeductionCents, row.currency)} was not applied to base pay.`,
        recommendedAction: "Hold row to apply unpaid leave adjustment before bank submission.",
      };
    case "BLOCKER_UNEXPLAINED_VARIANCE":
      return {
        rootCause: `Month-over-month net variance of ${formatMoneyFromCents(row.netDeltaCents, row.currency)} lacks a reconciling HR lifecycle event.`,
        recommendedAction: "Verify bonus/adjustment source document; hold if caused by data-entry error.",
      };
    case "BLOCKER_INVALID_TAX_OR_NET":
      return {
        rootCause: row.findings.map((f) => f.title).join("; "),
        recommendedAction: "Hold row until valid fiscal tax ID and mod-97 IBAN are supplied.",
      };
    case "WARNING_OTE_CAP_OR_OVERTIME":
      return {
        rootCause: top.detail,
        recommendedAction: "Review variable payout approval; acknowledge exception or hold if unapproved.",
      };
  }
}

export function buildDeterministicBatchExplanation(
  batch: PayrollBatch,
  summary: BatchReconciliationSummary
): AiBatchBrief {
  const flaggedRows = summary.rows.filter((r) => r.findings.length > 0);
  const blockerRows = flaggedRows.filter((r) => r.highestSeverity === "BLOCKER");
  const warningRows = flaggedRows.filter((r) => r.highestSeverity === "WARNING");

  const executiveSummary =
    summary.activeBlockersCount === 0
      ? `${batch.name} (${summary.totalEmployees} employees, ${formatMoneyFromCents(summary.releasedNetEurCents, "EUR")} eq. net released) has zero active blockers and is ${summary.gateStatus === "SEALED" ? "sealed for bank release" : "ready for dual HR Ops and Finance Controller sign-off"}.`
      : `${batch.name} is LOCKED with ${summary.activeBlockersCount} active blocker(s) across ${blockerRows.length} employee(s) and ${warningRows.length} warning(s). ${formatMoneyFromCents(summary.totalNetEurCents, "EUR")} eq. total net cannot be released until every blocker is held or approved with justification.`;

  const priorityActions: string[] = [];
  if (summary.duplicateIbanGroupCount > 0) {
    const g = summary.duplicateIbanGroups[0];
    priorityActions.push(
      `Resolve duplicate IBAN ${g.maskedIban} shared across ${g.employeeIds.join(" and ")} (${formatMoneyFromCents(g.totalNetCents, g.currency)} combined exposure).`
    );
  }
  for (const row of blockerRows.slice(0, 4)) {
    const action = buildEmployeeAction(row);
    priorityActions.push(`${row.employeeId} (${row.fullName}): ${action.recommendedAction}`);
  }
  if (priorityActions.length === 0) {
    priorityActions.push("Proceed to /signoff to complete dual verification and export payment-ready CSV.");
  }

  const employeeExplanations = flaggedRows.map((row) => {
    const info = buildEmployeeAction(row);
    return {
      employeeId: row.employeeId,
      fullName: row.fullName,
      rootCause: info.rootCause,
      recommendedAction: info.recommendedAction,
    };
  });

  const hrClarificationDraft =
    blockerRows.length === 0
      ? `HR Operations confirmed zero open blockers for ${batch.name} (${batch.periodLabel}).`
      : [
          `Subject: Action Required - Pre-Close Payroll Blockers (${batch.periodLabel})`,
          ``,
          `Hi HR Operations,`,
          ``,
          `PayrollGuard locked ${batch.name} with ${summary.activeBlockersCount} unresolved blocker(s). Please confirm or correct the following items before bank cut-off:`,
          ...blockerRows.map((row, idx) => {
            const info = buildEmployeeAction(row);
            return `${idx + 1}. ${row.employeeId} (${row.fullName}, ${row.department}): ${info.rootCause}`;
          }),
          ``,
          `Once confirmed, Finance will either hold affected rows for off-cycle processing or record signed exception overrides.`,
        ].join("\n");

  const slackDigest =
    `[PayrollGuard] ${batch.name} | Gate: ${summary.gateStatus} | ` +
    `Active Blockers: ${summary.activeBlockersCount} | Duplicate IBAN Groups: ${summary.duplicateIbanGroupCount} | ` +
    `Released Net: ${formatMoneyFromCents(summary.releasedNetEurCents, "EUR")} eq.`;

  return {
    batchId: batch.id,
    generatedAt: new Date().toISOString(),
    provider: "deterministic",
    model: "payrollguard-deterministic-v1",
    executiveSummary,
    priorityActions,
    employeeExplanations,
    hrClarificationDraft,
    slackDigest,
  };
}
