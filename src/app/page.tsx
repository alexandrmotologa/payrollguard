"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  FileCheck2,
  KeyRound,
  Lock,
  ShieldCheck,
  Table2,
} from "lucide-react";
import { AuditOutboxPanel } from "@/components/shared/AuditOutbox";
import { RowDecisionControls } from "@/components/shared/RowDecisionControls";
import {
  formatRuleLabel,
  GateStatusBadge,
  SeverityBadge,
} from "@/components/shared/StatusBadge";
import { formatMoneyFromCents } from "@/lib/domain/reconciler";
import { usePayrollGuard } from "@/lib/storage/store";
import type { ReconciledEmployeeResult } from "@/lib/storage/types";

function getRowBadge(row: ReconciledEmployeeResult) {
  if (row.decision?.status === "HOLD_FROM_BATCH") {
    return <SeverityBadge severity="HELD" />;
  }
  if (row.decision?.status === "APPROVED_EXCEPTION") {
    return <SeverityBadge severity="APPROVED_EXCEPTION" />;
  }
  return <SeverityBadge severity={row.highestSeverity} />;
}

export default function CommandCenterPage() {
  const {
    workspace,
    activeBatch,
    summary,
    liveSha256,
    setActiveBatch,
    notify,
  } = usePayrollGuard();

  const [masterFilter, setMasterFilter] = useState<"ALL_FLAGGED" | "UNRESOLVED_BLOCKERS">(
    "ALL_FLAGGED"
  );

  const unresolvedBlockers = useMemo(
    () =>
      summary.rows.filter(
        (r) =>
          r.highestSeverity === "BLOCKER" &&
          r.decision?.status !== "HOLD_FROM_BATCH" &&
          r.decision?.status !== "APPROVED_EXCEPTION"
      ),
    [summary.rows]
  );

  const anomalyRows = useMemo(() => {
    const flagged = summary.rows.filter(
      (r) => r.findings.length > 0 || r.decision !== null
    );
    const baseList =
      masterFilter === "UNRESOLVED_BLOCKERS"
        ? unresolvedBlockers
        : flagged.length > 0
          ? flagged
          : summary.rows;
    return [...baseList].sort((a, b) => {
      const rank = (r: ReconciledEmployeeResult) => {
        if (r.releaseDisposition === "BLOCKED") return 0;
        if (r.highestSeverity === "WARNING" && !r.decision) return 1;
        if (r.decision?.status === "HOLD_FROM_BATCH") return 2;
        if (r.decision?.status === "APPROVED_EXCEPTION") return 3;
        return 4;
      };
      return rank(a) - rank(b) || a.employeeId.localeCompare(b.employeeId);
    });
  }, [summary.rows, masterFilter, unresolvedBlockers]);

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
    anomalyRows[0]?.employeeId ?? ""
  );
  const [copiedHash, setCopiedHash] = useState(false);

  const selectedRow = useMemo(
    () =>
      anomalyRows.find((r) => r.employeeId === selectedEmployeeId) ??
      anomalyRows[0] ??
      null,
    [anomalyRows, selectedEmployeeId]
  );

  function handleJumpToNextBlocker() {
    if (unresolvedBlockers.length === 0) return;
    const currentIdx = unresolvedBlockers.findIndex(
      (r) => r.employeeId === selectedRow?.employeeId
    );
    const nextRow =
      unresolvedBlockers[(currentIdx + 1) % unresolvedBlockers.length];
    if (nextRow) setSelectedEmployeeId(nextRow.employeeId);
  }

  async function handleCopySha() {
    try {
      await navigator.clipboard.writeText(liveSha256);
      setCopiedHash(true);
      notify("info", "SHA-256 digest copied", liveSha256.slice(0, 24) + "...");
      setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      notify("error", "Clipboard unavailable", "Copy the SHA-256 digest manually.");
    }
  }

  return (
    <div className="space-y-4">
      {/* Slim Pre-Close Release Gate Banner */}
      <section
        aria-label="Pre-Close Release Gate"
        className="rounded-md border border-[#1E293B] bg-[#0F172A] px-4 py-3 text-white shadow-sm"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <GateStatusBadge status={summary.gateStatus} />

            <div className="flex min-w-0 max-w-full items-center gap-2">
              <label htmlFor="active-batch-select" className="sr-only">
                Active Payroll Batch
              </label>
              <select
                id="active-batch-select"
                value={activeBatch.id}
                onChange={(e) => setActiveBatch(e.target.value)}
                className="min-w-0 max-w-full truncate rounded border border-[#64748B] bg-[#1E293B] px-2.5 py-1 text-xs font-medium text-white"
              >
                {workspace.batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.periodLabel})
                  </option>
                ))}
              </select>
            </div>

            <span className="font-mono text-xs tabular-nums text-[#CBD5E1]">
              {summary.activeBlockersCount} active blocker{summary.activeBlockersCount === 1 ? "" : "s"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 rounded border border-[#334155] bg-[#1E293B]/80 px-2.5 py-1">
              {summary.gateStatus === "LOCKED" ? (
                <Lock className="h-3.5 w-3.5 text-[#F87171] shrink-0" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-[#34D399] shrink-0" aria-hidden="true" />
              )}
              <span className="text-[11px] font-medium text-[#94A3B8]">SHA-256</span>
              <code
                title={liveSha256}
                className="font-mono text-xs tabular-nums text-[#F8FAFC]"
              >
                {liveSha256.length > 20
                  ? `${liveSha256.slice(0, 10)}...${liveSha256.slice(-8)}`
                  : liveSha256}
              </code>
              <button
                type="button"
                onClick={handleCopySha}
                className="rounded p-1 text-[#CBD5E1] hover:bg-[#334155] hover:text-white"
                aria-label="Copy full SHA-256 digest"
              >
                {copiedHash ? (
                  <Check className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            <Link
              href="/audit"
              className="no-wrap-control inline-flex items-center gap-1.5 rounded border border-[#334155] bg-[#1E293B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#334155]"
            >
              <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Workbench</span>
            </Link>

            <Link
              href="/signoff"
              className="no-wrap-control inline-flex items-center gap-1.5 rounded bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF]"
            >
              <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign-Off & Export</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Master-Detail Critical Anomalies & IBAN Collisions */}
      <section
        aria-labelledby="master-detail-heading"
        className="rounded-md border border-[#CBD5E1] bg-white shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 id="master-detail-heading" className="text-base font-semibold text-[#0F172A]">
              Critical Anomalies & IBAN Collisions
            </h1>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMasterFilter("ALL_FLAGGED")}
                className={`no-wrap-control rounded border px-2.5 py-1 text-xs font-semibold ${
                  masterFilter === "ALL_FLAGGED"
                    ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                    : "border-[#CBD5E1] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9]"
                }`}
              >
                All Flagged
              </button>
              <button
                type="button"
                onClick={() => setMasterFilter("UNRESOLVED_BLOCKERS")}
                className={`no-wrap-control rounded border px-2.5 py-1 text-xs font-semibold ${
                  masterFilter === "UNRESOLVED_BLOCKERS"
                    ? "border-[#B91C1C] bg-[#B91C1C] text-white"
                    : "border-[#CBD5E1] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9]"
                }`}
              >
                Unresolved Blockers ({unresolvedBlockers.length})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-[#475569]">
              <span>{summary.blockedCount} blocked</span>
              <span>/</span>
              <span>{summary.heldCount} held</span>
              <span>/</span>
              <span>{summary.releasedCount} released</span>
            </div>
            {unresolvedBlockers.length > 0 ? (
              <button
                type="button"
                onClick={handleJumpToNextBlocker}
                className="no-wrap-control inline-flex items-center gap-1 rounded border border-[#1D4ED8] bg-[#EFF6FF] px-2.5 py-1 text-xs font-semibold text-[#1E40AF] hover:bg-[#DBEAFE]"
              >
                <span>Next Blocker</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        {summary.duplicateIbanGroups.length > 0 ? (
          <div className="border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#991B1B]">
                <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Duplicate IBAN Collision Detected ({summary.duplicateIbanGroups.length} group):
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {summary.duplicateIbanGroups.map((grp) => (
                  <div
                    key={grp.normalizedIban}
                    className="flex flex-wrap items-center gap-2 rounded border border-[#FCA5A5] bg-white px-2.5 py-1 text-xs"
                  >
                    <span className="font-mono font-semibold text-[#0F172A]">
                      {workspace.maskIbans ? grp.maskedIban : grp.normalizedIban}
                    </span>
                    <span className="text-[#475569]">
                      shared by {grp.employeeIds.join(" & ")} (
                      <span className="font-mono tabular-nums">
                        {formatMoneyFromCents(grp.totalNetCents, grp.currency)}
                      </span>
                      )
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedEmployeeId(grp.employeeIds[0])}
                      className="no-wrap-control rounded bg-[#B91C1C] px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-[#991B1B]"
                    >
                      Inspect<span className="sr-only"> collision {grp.maskedIban}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Master List */}
          <div className="border-b border-[#E2E8F0] lg:col-span-5 lg:border-b-0 lg:border-r">
            <div className="max-h-[540px] divide-y divide-[#E2E8F0] overflow-y-auto">
              {anomalyRows.map((row) => {
                const isSelected = selectedRow?.employeeId === row.employeeId;
                const primaryFinding = row.findings[0];
                const netDeltaSign = row.netDeltaCents >= 0 ? "+" : "";

                return (
                  <button
                    key={row.employeeId}
                    type="button"
                    onClick={() => setSelectedEmployeeId(row.employeeId)}
                    aria-pressed={isSelected}
                    className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors ${
                      isSelected
                        ? "bg-[#EFF6FF]"
                        : "bg-white hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[#0F172A]">
                          {row.employeeId}
                        </span>
                        <span className="truncate text-sm font-semibold text-[#0F172A]">
                          {row.fullName}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#475569]">
                        {row.department}
                        {primaryFinding ? ` / ${formatRuleLabel(primaryFinding.ruleCode)}` : " / Verified"}
                      </p>
                      <p className="mt-1 font-mono text-[11px] tabular-nums text-[#334155]">
                        IBAN: {workspace.maskIbans ? row.iban.masked : row.iban.normalized || "MISSING"}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      {getRowBadge(row)}
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          row.netDeltaCents > 0
                            ? "text-[#0F172A]"
                            : row.netDeltaCents < 0
                              ? "text-[#B45309]"
                              : "text-[#475569]"
                        }`}
                      >
                        {netDeltaSign}
                        {formatMoneyFromCents(row.netDeltaCents, row.currency)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Detail Panel */}
          <div className="p-4 sm:p-5 lg:col-span-7">
            {selectedRow ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-[#0F172A]">
                        {selectedRow.fullName}
                      </h2>
                      <span className="font-mono text-xs text-[#475569]">
                        {selectedRow.employeeId}
                      </span>
                      {getRowBadge(selectedRow)}
                    </div>
                    <p className="mt-1 text-xs text-[#475569]">
                      {selectedRow.department} / {selectedRow.costCenter} / Tax ID:{" "}
                      <span className="font-mono font-medium text-[#0F172A]">
                        {selectedRow.current.taxId || "MISSING"}
                      </span>
                    </p>
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="text-[11px] font-semibold text-[#475569]">Bank IBAN</p>
                    <p className="font-mono text-xs font-semibold tabular-nums text-[#0F172A]">
                      {workspace.maskIbans
                        ? selectedRow.iban.masked
                        : selectedRow.iban.normalized || "MISSING"}
                    </p>
                  </div>
                </div>

                {/* Deterministic Cent Math Breakdown */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                    <p className="text-[11px] font-medium text-[#475569]">Prior Net</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                      {selectedRow.prior
                        ? formatMoneyFromCents(selectedRow.prior.netCents, selectedRow.currency)
                        : "None (New)"}
                    </p>
                  </div>
                  <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                    <p className="text-[11px] font-medium text-[#475569]">Current Gross</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                      {formatMoneyFromCents(selectedRow.current.grossCents, selectedRow.currency)}
                    </p>
                  </div>
                  <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                    <p className="text-[11px] font-medium text-[#475569]">Current Net</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                      {formatMoneyFromCents(selectedRow.current.netCents, selectedRow.currency)}
                    </p>
                  </div>
                  <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                    <p className="text-[11px] font-medium text-[#475569]">Net Delta</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                      {selectedRow.netDeltaCents >= 0 ? "+" : ""}
                      {formatMoneyFromCents(selectedRow.netDeltaCents, selectedRow.currency)}
                    </p>
                  </div>
                </div>

                {selectedRow.expectedBaseCents !== null ||
                selectedRow.workedBusinessDays !== selectedRow.periodBusinessDays ? (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                      <p className="text-[11px] font-medium text-[#475569]">Worked / Period Days</p>
                      <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#0F172A]">
                        {selectedRow.workedBusinessDays} / {selectedRow.periodBusinessDays} business days
                      </p>
                    </div>
                    <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                      <p className="text-[11px] font-medium text-[#475569]">Expected Base</p>
                      <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#0F172A]">
                        {selectedRow.expectedBaseCents !== null
                          ? formatMoneyFromCents(selectedRow.expectedBaseCents, selectedRow.currency)
                          : formatMoneyFromCents(selectedRow.current.contractBaseCents, selectedRow.currency)}
                      </p>
                    </div>
                    <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                      <p className="text-[11px] font-medium text-[#475569]">Paid Base</p>
                      <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[#0F172A]">
                        {formatMoneyFromCents(selectedRow.current.basePaidCents, selectedRow.currency)}
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Triggered Findings */}
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#0F172A]">
                    Deterministic Audit Findings ({selectedRow.findings.length})
                  </h3>
                  {selectedRow.findings.length === 0 ? (
                    <div className="rounded border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs text-[#065F46]">
                      All 7 integrity checks passed. No exceptions require manual sign-off.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {selectedRow.findings.map((finding) => (
                        <div
                          key={finding.id}
                          className={`rounded border p-3 ${
                            finding.severity === "BLOCKER"
                              ? "border-[#FECACA] bg-[#FEF2F2]"
                              : "border-[#FDE68A] bg-[#FFFBEB]"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <AlertTriangle
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  finding.severity === "BLOCKER"
                                    ? "text-[#B91C1C]"
                                    : "text-[#B45309]"
                                }`}
                                aria-hidden="true"
                              />
                              <span className="text-xs font-semibold text-[#0F172A]">
                                {finding.title}
                              </span>
                            </div>
                            <SeverityBadge
                              severity={finding.severity}
                              label={formatRuleLabel(finding.ruleCode)}
                            />
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[#334155]">
                            {finding.detail}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Linked HR Lifecycle Events */}
                {selectedRow.events.length > 0 ? (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-[#0F172A]">
                      Linked HR Lifecycle Events
                    </h3>
                    <div className="divide-y divide-[#E2E8F0] rounded border border-[#E2E8F0]">
                      {selectedRow.events.map((ev) => (
                        <div key={ev.id} className="px-3 py-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-[#1D4ED8]">
                              {ev.eventType} ({ev.effectiveDate})
                            </span>
                            <span className="text-[#475569]">Approved by {ev.approvedBy}</span>
                          </div>
                          <p className="mt-0.5 text-[#334155]">{ev.note}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Human Exception Gate */}
                <RowDecisionControls
                  key={`${selectedRow.employeeId}-${selectedRow.decision?.decidedAt ?? "none"}`}
                  row={selectedRow}
                />
              </div>
            ) : (
              <p className="text-sm text-[#475569]">No employee rows loaded in active batch.</p>
            )}
          </div>
        </div>
      </section>

      {/* Batch Financial Summary Strip */}
      <section
        aria-label="Batch Financial Summary"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="rounded-md border border-[#E2E8F0] bg-white px-4 py-3">
          <p className="text-xs font-medium text-[#475569]">Total Batch Gross (EUR eq.)</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0F172A]">
            {formatMoneyFromCents(summary.totalGrossEurCents, "EUR")}
          </p>
        </div>
        <div className="rounded-md border border-[#E2E8F0] bg-white px-4 py-3">
          <p className="text-xs font-medium text-[#475569]">Released Net (EUR eq.)</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#047857]">
            {formatMoneyFromCents(summary.releasedNetEurCents, "EUR")}
          </p>
        </div>
        <div className="rounded-md border border-[#E2E8F0] bg-white px-4 py-3">
          <p className="text-xs font-medium text-[#475569]">Held Net (EUR eq.)</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#B45309]">
            {formatMoneyFromCents(summary.heldNetEurCents, "EUR")}
          </p>
        </div>
        <div className="rounded-md border border-[#E2E8F0] bg-white px-4 py-3">
          <p className="text-xs font-medium text-[#475569]">Prior Close Net (EUR eq.)</p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0F172A]">
            {formatMoneyFromCents(summary.priorNetEurCents, "EUR")}
          </p>
        </div>
      </section>

      {/* Autopilot vs Human Responsibility Matrix + Outbox / Audit Trail */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section
          aria-labelledby="matrix-heading"
          className="rounded-md border border-[#E2E8F0] bg-white lg:col-span-5"
        >
          <div className="border-b border-[#E2E8F0] px-4 py-3">
            <h2 id="matrix-heading" className="text-sm font-semibold text-[#0F172A]">
              Autopilot vs. Human Gate Matrix
            </h2>
          </div>
          <div className="divide-y divide-[#E2E8F0] text-xs">
            <div className="grid grid-cols-12 gap-2 px-4 py-2.5">
              <span className="col-span-5 font-semibold text-[#0F172A]">
                Deterministic Engine
              </span>
              <span className="col-span-7 text-[#334155]">
                Integer-cent deltas, ISO 13616 IBAN mod-97, duplicate IBAN grouping, pro-rata, and unpaid leave deductions.
              </span>
            </div>
            <div className="grid grid-cols-12 gap-2 px-4 py-2.5">
              <span className="col-span-5 font-semibold text-[#0F172A]">
                AI Narrative Layer
              </span>
              <span className="col-span-7 text-[#334155]">
                Summarizes verified anomalies and drafts HR clarification notices with deterministic fallback.
              </span>
            </div>
            <div className="grid grid-cols-12 gap-2 px-4 py-2.5">
              <span className="col-span-5 font-semibold text-[#0F172A]">
                Human Gate (Mandatory)
              </span>
              <span className="col-span-7 text-[#334155]">
                Hold rows, record justified blocker overrides, and execute dual HR Ops + Finance Controller sign-off.
              </span>
            </div>
          </div>
        </section>

        <div className="lg:col-span-7">
          <AuditOutboxPanel />
        </div>
      </div>

      {/* Audit Trail */}
      <section
        aria-labelledby="audit-trail-heading"
        className="rounded-md border border-[#E2E8F0] bg-white"
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
          <h2 id="audit-trail-heading" className="text-sm font-semibold text-[#0F172A]">
            Pre-Close Audit Trail
          </h2>
          <span className="font-mono text-xs tabular-nums text-[#475569]">
            {workspace.auditLog.length} events
          </span>
        </div>
        <div className="divide-y divide-[#E2E8F0]">
          {workspace.auditLog.slice(0, 6).map((ev) => (
            <div
              key={ev.id}
              className="flex flex-col gap-1 px-4 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <span className="font-semibold text-[#0F172A]">{ev.actor}</span>
                <span className="mx-1.5 text-[#94A3B8]">/</span>
                <span className="text-[#334155]">{ev.detail}</span>
              </div>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#64748B]">
                {ev.timestamp.slice(0, 19).replace("T", " ")} UTC
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
