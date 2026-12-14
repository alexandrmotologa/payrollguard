"use client";

import React, { useState } from "react";
import { Ban, CheckCircle2, RotateCcw } from "lucide-react";
import { usePayrollGuard } from "@/lib/storage/store";
import type { ReconciledEmployeeResult, ReviewerRole } from "@/lib/storage/types";

export function RowDecisionControls({ row }: { row: ReconciledEmployeeResult }) {
  const { decideRow } = usePayrollGuard();
  const [reviewerName, setReviewerName] = useState(
    row.decision?.reviewerName || "Noah Van Dijk"
  );
  const [reviewerRole, setReviewerRole] = useState<ReviewerRole>(
    row.decision?.reviewerRole || "FINANCE_CONTROLLER"
  );
  const [reason, setReason] = useState(row.decision?.reason || "");
  const [formError, setFormError] = useState<string | null>(null);

  function handleHold() {
    setFormError(null);
    decideRow({
      employeeId: row.employeeId,
      status: "HOLD_FROM_BATCH",
      reviewerName,
      reviewerRole,
      reason:
        reason.trim() ||
        `Held ${row.employeeId} (${row.fullName}) from bank file pending payroll correction.`,
    });
  }

  function handleApprove(e: React.FormEvent) {
    e.preventDefault();
    if (reviewerName.trim().length < 2) {
      setFormError("Reviewer name is required.");
      return;
    }
    if (reason.trim().length < 12) {
      setFormError("Enter an audit justification of at least 12 characters.");
      return;
    }
    setFormError(null);
    decideRow({
      employeeId: row.employeeId,
      status: "APPROVED_EXCEPTION",
      reviewerName,
      reviewerRole,
      reason,
    });
  }

  function handleReopen() {
    setFormError(null);
    decideRow({
      employeeId: row.employeeId,
      status: "PENDING_REVIEW",
      reviewerName,
      reviewerRole,
      reason: "",
    });
  }

  const trimmedLen = reason.trim().length;

  return (
    <div className="space-y-3 rounded border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-[#0F172A]">Human Exception Gate</h4>
        {row.decision ? (
          <button
            type="button"
            onClick={handleReopen}
            className="no-wrap-control inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Reopen Review</span>
          </button>
        ) : null}
      </div>

      {row.decision ? (
        <div className="rounded border border-[#CBD5E1] bg-white p-2.5 text-xs text-[#334155]">
          <p className="font-semibold text-[#0F172A]">
            {row.decision.status === "HOLD_FROM_BATCH"
              ? "Held From Payment Batch"
              : "Exception Approved"}
          </p>
          <p className="mt-0.5 text-[#475569]">
            {row.decision.reviewerName} ({row.decision.reviewerRole === "HR_OPS" ? "HR Ops" : "Finance Controller"})
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#0F172A]">
            &quot;{row.decision.reason}&quot;
          </p>
        </div>
      ) : null}

      <form onSubmit={handleApprove} className="space-y-2.5">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <label
              htmlFor={`reviewer-name-${row.employeeId}`}
              className="block text-[11px] font-semibold text-[#334155]"
            >
              Reviewer Name
            </label>
            <input
              id={`reviewer-name-${row.employeeId}`}
              type="text"
              value={reviewerName}
              onChange={(e) => setReviewerName(e.target.value)}
              className="mt-1 w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs text-[#0F172A]"
            />
          </div>
          <div>
            <label
              htmlFor={`reviewer-role-${row.employeeId}`}
              className="block text-[11px] font-semibold text-[#334155]"
            >
              Reviewer Role
            </label>
            <select
              id={`reviewer-role-${row.employeeId}`}
              value={reviewerRole}
              onChange={(e) => setReviewerRole(e.target.value as ReviewerRole)}
              className="mt-1 w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs text-[#0F172A]"
            >
              <option value="FINANCE_CONTROLLER">Finance Controller</option>
              <option value="HR_OPS">HR Operations</option>
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label
              htmlFor={`reason-${row.employeeId}`}
              className="block text-[11px] font-semibold text-[#334155]"
            >
              Audit Justification (min 12 chars to approve)
            </label>
            <span className="font-mono text-[11px] tabular-nums text-[#475569]">
              {trimmedLen}/12+
            </span>
          </div>
          <textarea
            id={`reason-${row.employeeId}`}
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Document verified HR ticket, bank mandate check, or off-cycle hold reason..."
            className="mt-1 w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs text-[#0F172A] placeholder:text-[#64748B]"
          />
          {formError ? (
            <p className="mt-1 text-xs font-medium text-[#B91C1C]" role="alert">
              {formError}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleHold}
            className="no-wrap-control inline-flex items-center gap-1.5 rounded border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] active:scale-[0.98]"
          >
            <Ban className="h-3.5 w-3.5 text-[#B91C1C]" aria-hidden="true" />
            <span>Hold Row From Payment</span>
          </button>

          <button
            type="submit"
            className="no-wrap-control inline-flex items-center gap-1.5 rounded bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] active:scale-[0.98]"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Approve Exception</span>
          </button>
        </div>
      </form>
    </div>
  );
}
