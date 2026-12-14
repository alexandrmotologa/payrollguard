import React from "react";
import type { GateStatus, RuleCode } from "@/lib/storage/types";

export function formatRuleLabel(code: RuleCode): string {
  switch (code) {
    case "BLOCKER_UNEXPLAINED_VARIANCE":
      return "Unexplained Variance";
    case "BLOCKER_DUPLICATE_IBAN":
      return "Duplicate IBAN";
    case "BLOCKER_PRORATA_MISMATCH":
      return "Pro-Rata Mismatch";
    case "BLOCKER_MISSING_UNPAID_DEDUCTION":
      return "Missing Unpaid Deduction";
    case "BLOCKER_TERMINATED_IN_BATCH":
      return "Terminated Active";
    case "BLOCKER_INVALID_TAX_OR_NET":
      return "Invalid Tax / IBAN";
    case "WARNING_OTE_CAP_OR_OVERTIME":
      return "OTE / Overtime Spike";
  }
}

export function SeverityBadge({
  severity,
  label,
}: {
  severity: "BLOCKER" | "WARNING" | "VERIFIED" | "HELD" | "APPROVED_EXCEPTION";
  label?: string;
}) {
  const styles: Record<typeof severity, string> = {
    BLOCKER: "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]",
    WARNING: "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]",
    VERIFIED: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]",
    HELD: "bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]",
    APPROVED_EXCEPTION: "bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]",
  };

  const defaultLabels: Record<typeof severity, string> = {
    BLOCKER: "Blocker",
    WARNING: "Warning",
    VERIFIED: "Verified",
    HELD: "Held",
    APPROVED_EXCEPTION: "Approved Exception",
  };

  return (
    <span
      className={`no-wrap-control inline-flex items-center rounded border px-2 py-0.5 text-xs font-semibold tracking-tight ${styles[severity]}`}
    >
      {label ?? defaultLabels[severity]}
    </span>
  );
}

export function GateStatusBadge({ status }: { status: GateStatus }) {
  if (status === "SEALED") {
    return (
      <span className="no-wrap-control inline-flex items-center rounded border border-[#059669]/40 bg-[#047857] px-2.5 py-1 text-xs font-semibold text-white">
        Gate Sealed
      </span>
    );
  }
  if (status === "READY_FOR_DISBURSEMENT") {
    return (
      <span className="no-wrap-control inline-flex items-center rounded border border-[#3B82F6]/40 bg-[#1D4ED8] px-2.5 py-1 text-xs font-semibold text-white">
        Ready for Sign-Off
      </span>
    );
  }
  return (
    <span className="no-wrap-control inline-flex items-center rounded border border-[#EF4444]/50 bg-[#B91C1C] px-2.5 py-1 text-xs font-semibold text-white">
      Gate Locked
    </span>
  );
}
