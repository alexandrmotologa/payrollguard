import { createSeedWorkspace } from "../data/seed";
import { reconcilePayrollBatch } from "../domain/reconciler";
import {
  AiBatchBrief,
  AuditEvent,
  AuditRulesConfig,
  AuditRulesConfigSchema,
  ExceptionDecisionStatus,
  HrLifecycleEvent,
  OutboxMessage,
  PayrollBatch,
  PayrollGuardWorkspace,
  PayrollLedgerRow,
  ReviewerRole,
} from "./types";

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function appendAudit(
  workspace: PayrollGuardWorkspace,
  event: Omit<AuditEvent, "id" | "timestamp">
): AuditEvent[] {
  const entry: AuditEvent = {
    id: makeId("AUD"),
    timestamp: nowIso(),
    ...event,
  };
  return [entry, ...workspace.auditLog].slice(0, 120);
}

export function getActiveBatch(workspace: PayrollGuardWorkspace): PayrollBatch {
  return (
    workspace.batches.find((b) => b.id === workspace.activeBatchId) ??
    workspace.batches[0]
  );
}

export function applySetActiveBatch(
  workspace: PayrollGuardWorkspace,
  batchId: string
): PayrollGuardWorkspace {
  const exists = workspace.batches.some((b) => b.id === batchId);
  if (!exists) return workspace;
  return {
    ...workspace,
    version: workspace.version + 1,
    activeBatchId: batchId,
  };
}

export function applyToggleMaskIbans(
  workspace: PayrollGuardWorkspace,
  maskIbans: boolean
): PayrollGuardWorkspace {
  return {
    ...workspace,
    version: workspace.version + 1,
    maskIbans,
  };
}

export function applyRowDecision(
  workspace: PayrollGuardWorkspace,
  batchId: string,
  input: {
    employeeId: string;
    status: ExceptionDecisionStatus;
    reviewerName: string;
    reviewerRole: ReviewerRole;
    reason: string;
  }
): PayrollGuardWorkspace {
  const reviewerName = input.reviewerName.trim();
  const reason = input.reason.trim();

  if (input.status === "APPROVED_EXCEPTION") {
    if (reviewerName.length < 2) {
      throw new Error("Reviewer name is required to approve an exception.");
    }
    if (reason.length < 12) {
      throw new Error("Exception approval requires a justification of at least 12 characters.");
    }
  }

  const effectiveReviewer = reviewerName || "Finance Controller";
  const effectiveReason =
    input.status === "HOLD_FROM_BATCH"
      ? reason || "Held from batch for off-cycle payroll verification."
      : reason;

  let actionDetail = "";
  const batches = workspace.batches.map((batch) => {
    if (batch.id !== batchId) return batch;

    const nextDecisions = { ...batch.decisions };
    if (input.status === "PENDING_REVIEW") {
      delete nextDecisions[input.employeeId];
      actionDetail = `Reopened ${input.employeeId} to PENDING_REVIEW.`;
    } else {
      nextDecisions[input.employeeId] = {
        employeeId: input.employeeId,
        status: input.status,
        reviewerName: effectiveReviewer,
        reviewerRole: input.reviewerRole,
        reason: effectiveReason,
        decidedAt: nowIso(),
      };
      actionDetail = `${input.status} recorded for ${input.employeeId} by ${effectiveReviewer} (${input.reviewerRole}): "${effectiveReason}"`;
    }

    return {
      ...batch,
      decisions: nextDecisions,
      hrSignoff: null,
      financeSignoff: null,
      manifestSha256: null,
    };
  });

  return {
    ...workspace,
    version: workspace.version + 1,
    batches,
    auditLog: appendAudit(workspace, {
      actor: effectiveReviewer,
      action:
        input.status === "PENDING_REVIEW"
          ? "DECISION_REOPENED"
          : input.status === "HOLD_FROM_BATCH"
            ? "ROW_HELD"
            : "EXCEPTION_APPROVED",
      targetId: input.employeeId,
      detail: actionDetail,
    }),
  };
}

export function applyRulesUpdate(
  workspace: PayrollGuardWorkspace,
  rawRules: AuditRulesConfig
): PayrollGuardWorkspace {
  const rules = AuditRulesConfigSchema.parse(rawRules);
  const batches = workspace.batches.map((batch) => {
    if (batch.id !== workspace.activeBatchId) {
      const recheck = reconcilePayrollBatch(batch, rules);
      if (recheck.activeBlockersCount > 0) {
        return {
          ...batch,
          hrSignoff: null,
          financeSignoff: null,
          manifestSha256: null,
        };
      }
      return batch;
    }
    return {
      ...batch,
      hrSignoff: null,
      financeSignoff: null,
      manifestSha256: null,
    };
  });

  return {
    ...workspace,
    version: workspace.version + 1,
    rules,
    maskIbans: rules.defaultMaskIbans,
    batches,
    auditLog: appendAudit(workspace, {
      actor: "Finance Policy Admin",
      action: "RULES_UPDATED",
      targetId: workspace.activeBatchId,
      detail: `Updated thresholds: variance ${(rules.varianceThreshold * 100).toFixed(0)}%, reconciliation tolerance ${(rules.reconciliationToleranceCents / 100).toFixed(2)}, pro-rata tolerance ${(rules.prorataToleranceCents / 100).toFixed(2)}, OTE cap ${rules.oteCapMultiplier}x, period mode ${rules.periodBusinessDaysMode} (${rules.periodBusinessDays} days).`,
    }),
  };
}

export function applySignOff(
  workspace: PayrollGuardWorkspace,
  batchId: string,
  input: {
    role: ReviewerRole;
    signerName: string;
    notes: string;
    manifestSha256: string;
  }
): PayrollGuardWorkspace {
  const signerName = input.signerName.trim();
  if (signerName.length < 2) {
    throw new Error("Signer full name must be at least 2 characters.");
  }

  const target = workspace.batches.find((b) => b.id === batchId);
  if (!target) {
    throw new Error("Target payroll batch not found.");
  }

  const summary = reconcilePayrollBatch(target, workspace.rules);
  if (summary.activeBlockersCount > 0) {
    throw new Error(
      `Cannot sign off while ${summary.activeBlockersCount} active blocker(s) remain unresolved.`
    );
  }
  if (summary.releasedCount === 0) {
    throw new Error("Cannot sign off a batch with zero released payable rows.");
  }

  let bothSigned = false;
  const record = {
    role: input.role,
    signerName,
    signedAt: nowIso(),
    notes: input.notes.trim(),
    manifestSha256: input.manifestSha256,
  };

  const batches = workspace.batches.map((batch) => {
    if (batch.id !== batchId) return batch;
    const nextHr = input.role === "HR_OPS" ? record : batch.hrSignoff;
    const nextFin = input.role === "FINANCE_CONTROLLER" ? record : batch.financeSignoff;
    bothSigned = Boolean(nextHr && nextFin);
    return {
      ...batch,
      hrSignoff: nextHr,
      financeSignoff: nextFin,
      manifestSha256: bothSigned ? input.manifestSha256 : null,
    };
  });

  const sealedOutboxItem: OutboxMessage = {
    id: makeId("OUT"),
    channel: "slack",
    recipient: "#finance-payroll",
    subject: `Pre-Close Gate SEALED: ${target.name}`,
    body: `Dual sign-off completed by HR Ops and Finance Controller. ${summary.releasedCount} payable rows released (${summary.heldCount} held). SHA-256: ${input.manifestSha256}`,
    status: "queued",
    createdAt: nowIso(),
    dispatchedAt: null,
  };

  const nextOutbox: OutboxMessage[] = bothSigned
    ? [sealedOutboxItem, ...workspace.outbox].slice(0, 60)
    : workspace.outbox;

  return {
    ...workspace,
    version: workspace.version + 1,
    batches,
    outbox: nextOutbox,
    auditLog: appendAudit(workspace, {
      actor: signerName,
      action: bothSigned ? "BATCH_SEALED" : `${input.role}_SIGNED`,
      targetId: batchId,
      detail: bothSigned
        ? `${input.role} signed and sealed ${target.name} with SHA-256 ${input.manifestSha256.slice(0, 16)}...`
        : `${input.role} verification recorded for ${target.name}.`,
    }),
  };
}

export function applyUploadedBatch(
  workspace: PayrollGuardWorkspace,
  input: {
    name: string;
    periodLabel: string;
    periodStartDate: string;
    periodEndDate: string;
    currentRows: PayrollLedgerRow[];
    priorRows: PayrollLedgerRow[];
    hrEvents: HrLifecycleEvent[];
  }
): PayrollGuardWorkspace {
  const batchId = `batch-upload-${Date.now().toString(36)}`;
  const newBatch: PayrollBatch = {
    id: batchId,
    name: input.name.trim() || "Uploaded Close Batch",
    periodLabel: input.periodLabel.trim() || "Custom Period",
    periodStartDate: input.periodStartDate,
    periodEndDate: input.periodEndDate,
    scenarioKind: "custom",
    currentRows: input.currentRows,
    priorRows: input.priorRows,
    hrEvents: input.hrEvents,
    decisions: {},
    hrSignoff: null,
    financeSignoff: null,
    aiBrief: null,
    manifestSha256: null,
  };

  // Keep seed batches plus up to 6 recent custom uploads
  const nonOldCustom = workspace.batches.filter(
    (b) => b.scenarioKind !== "custom"
  );
  const recentCustom = workspace.batches
    .filter((b) => b.scenarioKind === "custom")
    .slice(0, 4);

  return {
    ...workspace,
    version: workspace.version + 1,
    activeBatchId: batchId,
    batches: [newBatch, ...recentCustom, ...nonOldCustom],
    auditLog: appendAudit(workspace, {
      actor: "Batch Intake",
      action: "CSV_BATCH_IMPORTED",
      targetId: batchId,
      detail: `Imported ${input.currentRows.length} current rows, ${input.priorRows.length} prior rows, and ${input.hrEvents.length} HR events for ${newBatch.name}.`,
    }),
  };
}

export function applyAiBriefToBatch(
  workspace: PayrollGuardWorkspace,
  batchId: string,
  brief: AiBatchBrief
): PayrollGuardWorkspace {
  const batches = workspace.batches.map((b) =>
    b.id === batchId ? { ...b, aiBrief: brief } : b
  );
  return {
    ...workspace,
    version: workspace.version + 1,
    batches,
    auditLog: appendAudit(workspace, {
      actor: `AI Explainer (${brief.provider})`,
      action: "AI_BRIEF_GENERATED",
      targetId: batchId,
      detail: `Generated structured variance brief via ${brief.model}.`,
    }),
  };
}

export function applyOutboxMessageStatus(
  workspace: PayrollGuardWorkspace,
  messageId: string,
  status: "dispatched" | "failed"
): PayrollGuardWorkspace {
  const outbox = workspace.outbox.map((m) =>
    m.id === messageId
      ? {
          ...m,
          status,
          dispatchedAt: status === "dispatched" ? nowIso() : m.dispatchedAt,
        }
      : m
  );
  return {
    ...workspace,
    version: workspace.version + 1,
    outbox,
    auditLog: appendAudit(workspace, {
      actor: "Outbox Dispatcher",
      action: status === "dispatched" ? "OUTBOX_DISPATCHED" : "OUTBOX_FAILED",
      targetId: messageId,
      detail: `Outbox message ${messageId} marked ${status}.`,
    }),
  };
}

export function applyQueueOutboxMessage(
  workspace: PayrollGuardWorkspace,
  input: {
    channel: OutboxMessage["channel"];
    recipient: string;
    subject: string;
    body: string;
  }
): PayrollGuardWorkspace {
  const msg: OutboxMessage = {
    id: makeId("OUT"),
    channel: input.channel,
    recipient: input.recipient.trim(),
    subject: input.subject.trim(),
    body: input.body.trim(),
    status: "queued",
    createdAt: nowIso(),
    dispatchedAt: null,
  };
  return {
    ...workspace,
    version: workspace.version + 1,
    outbox: [msg, ...workspace.outbox].slice(0, 60),
  };
}

export function applyResetWorkspace(): PayrollGuardWorkspace {
  return createSeedWorkspace();
}
