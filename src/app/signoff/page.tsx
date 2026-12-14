"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  Download,
  FileText,
  Lock,
  Printer,
  ShieldCheck,
} from "lucide-react";
import {
  formatRuleLabel,
  GateStatusBadge,
  SeverityBadge,
} from "@/components/shared/StatusBadge";
import { serializePaymentReadyCsv } from "@/lib/domain/csv-parser";
import {
  buildMarkdownAuditReport,
  generatePreCloseManifest,
} from "@/lib/domain/manifest";
import { formatMoneyFromCents } from "@/lib/domain/reconciler";
import { usePayrollGuard } from "@/lib/storage/store";
import { triggerBrowserDownload } from "@/lib/utils/download";

export default function SignOffAndExportPage() {
  const { workspace, activeBatch, summary, liveSha256, signOffBatch, notify } =
    usePayrollGuard();

  const [hrName, setHrName] = useState(
    activeBatch.hrSignoff?.signerName || "Ana Moldovan"
  );
  const [hrNotes, setHrNotes] = useState(
    activeBatch.hrSignoff?.notes || "HRIS joiner, exit, and leave records verified."
  );

  const [finName, setFinName] = useState(
    activeBatch.financeSignoff?.signerName || "Noah Van Dijk"
  );
  const [finNotes, setFinNotes] = useState(
    activeBatch.financeSignoff?.notes ||
      "Exception log reviewed; approved rows authorized for bank release."
  );

  const canSignOff =
    summary.activeBlockersCount === 0 && summary.releasedCount > 0;
  const isLocked = summary.gateStatus === "LOCKED";

  function handleHrSign(e: React.FormEvent) {
    e.preventDefault();
    signOffBatch({
      role: "HR_OPS",
      signerName: hrName,
      notes: hrNotes,
    });
  }

  function handleFinanceSign(e: React.FormEvent) {
    e.preventDefault();
    signOffBatch({
      role: "FINANCE_CONTROLLER",
      signerName: finName,
      notes: finNotes,
    });
  }

  function handleDownloadPaymentCsv() {
    if (isLocked) {
      notify(
        "error",
        "Export blocked",
        "Resolve every active blocker before exporting the bank payment CSV."
      );
      return;
    }
    const csv = serializePaymentReadyCsv(
      summary.rows,
      activeBatch.id,
      liveSha256
    );
    triggerBrowserDownload(
      `${activeBatch.id}-payment-ready.csv`,
      csv,
      "text/csv;charset=utf-8"
    );
    notify(
      "success",
      "Payment-ready CSV exported",
      `${summary.releasedCount} released rows included (${summary.heldCount} held rows excluded).`
    );
  }

  async function handleDownloadManifestJson() {
    const manifest = await generatePreCloseManifest(
      activeBatch,
      summary,
      workspace.rules
    );
    triggerBrowserDownload(
      `${activeBatch.id}-manifest.json`,
      JSON.stringify(
        {
          sha256: manifest.sha256,
          gateStatus: summary.gateStatus,
          signoffs: {
            hrOps: activeBatch.hrSignoff,
            financeController: activeBatch.financeSignoff,
          },
          manifest: manifest.payload,
        },
        null,
        2
      ),
      "application/json;charset=utf-8"
    );
    notify("success", "Manifest JSON downloaded", `SHA-256: ${manifest.sha256.slice(0, 16)}...`);
  }

  function handleDownloadMarkdownPack() {
    const md = buildMarkdownAuditReport(
      activeBatch,
      summary,
      liveSha256,
      workspace.maskIbans
    );
    triggerBrowserDownload(
      `${activeBatch.id}-audit-pack.md`,
      md,
      "text/markdown;charset=utf-8"
    );
    notify("success", "Audit Pack downloaded", "Markdown sign-off report saved.");
  }

  return (
    <div className="space-y-4">
      {/* Gate Summary & Exports Bar */}
      <section className="no-print rounded-md border border-[#1E293B] bg-[#0F172A] p-4 text-white">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <GateStatusBadge status={summary.gateStatus} />
              <h1 className="text-base font-semibold text-white">
                {activeBatch.name}
              </h1>
            </div>
            <p className="font-mono text-xs tabular-nums text-[#CBD5E1]">
              SHA-256: {liveSha256}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPaymentCsv}
              disabled={isLocked}
              className="no-wrap-control inline-flex items-center gap-1.5 rounded bg-[#047857] px-3 py-2 text-xs font-semibold text-white hover:bg-[#065F46] disabled:cursor-not-allowed disabled:bg-[#334155] disabled:text-[#94A3B8]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Payment-Ready CSV</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadManifestJson}
              className="no-wrap-control inline-flex items-center gap-1.5 rounded border border-[#334155] bg-[#1E293B] px-3 py-2 text-xs font-semibold text-white hover:bg-[#334155]"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Manifest JSON</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadMarkdownPack}
              className="no-wrap-control inline-flex items-center gap-1.5 rounded border border-[#334155] bg-[#1E293B] px-3 py-2 text-xs font-semibold text-white hover:bg-[#334155]"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Audit Pack (.md)</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="no-wrap-control inline-flex items-center gap-1.5 rounded bg-[#1D4ED8] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Print A4 Report</span>
            </button>
          </div>
        </div>
      </section>

      {/* Dual Sign-Off Checklist */}
      {isLocked ? (
        <div
          role="alert"
          className="no-print flex items-center gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]"
        >
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Dual sign-off and bank CSV export remain locked until all {summary.activeBlockersCount} active blocker(s) are held or approved with audit justification.
          </span>
        </div>
      ) : null}

      <div className="no-print grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* HR Ops Sign-Off */}
        <section className="rounded-md border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              1. HR Ops Verification
            </h2>
            {activeBatch.hrSignoff ? (
              <span className="no-wrap-control inline-flex items-center gap-1 rounded bg-[#ECFDF5] px-2 py-0.5 text-xs font-semibold text-[#065F46]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Signed</span>
              </span>
            ) : (
              <span className="no-wrap-control rounded bg-[#F1F5F9] px-2 py-0.5 text-xs font-semibold text-[#475569]">
                Pending
              </span>
            )}
          </div>

          <form onSubmit={handleHrSign} className="mt-3 space-y-3">
            <div>
              <label htmlFor="hr-signer-name" className="block text-xs font-semibold text-[#0F172A]">
                HR Ops Signer Name
              </label>
              <input
                id="hr-signer-name"
                type="text"
                value={hrName}
                onChange={(e) => setHrName(e.target.value)}
                className="mt-1 w-full rounded border border-[#CBD5E1] px-3 py-1.5 text-xs text-[#0F172A]"
              />
            </div>
            <div>
              <label htmlFor="hr-signer-notes" className="block text-xs font-semibold text-[#0F172A]">
                Verification Notes
              </label>
              <textarea
                id="hr-signer-notes"
                rows={2}
                value={hrNotes}
                onChange={(e) => setHrNotes(e.target.value)}
                className="mt-1 w-full rounded border border-[#CBD5E1] px-3 py-1.5 text-xs text-[#0F172A]"
              />
            </div>
            {activeBatch.hrSignoff ? (
              <p className="font-mono text-[11px] text-[#065F46]">
                Signed by {activeBatch.hrSignoff.signerName} at{" "}
                {activeBatch.hrSignoff.signedAt.slice(0, 19).replace("T", " ")} UTC (Digest{" "}
                {activeBatch.hrSignoff.manifestSha256 === liveSha256 ? "matches" : "stale"}:{" "}
                {activeBatch.hrSignoff.manifestSha256.slice(0, 12)}...)
              </p>
            ) : null}
            <button
              type="submit"
              disabled={!canSignOff}
              className="no-wrap-control rounded bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#64748B]"
            >
              {activeBatch.hrSignoff ? "Update HR Ops Sign-Off" : "Record HR Ops Sign-Off"}
            </button>
          </form>
        </section>

        {/* Finance Controller Sign-Off */}
        <section className="rounded-md border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              2. Finance Controller Release
            </h2>
            {activeBatch.financeSignoff ? (
              <span className="no-wrap-control inline-flex items-center gap-1 rounded bg-[#ECFDF5] px-2 py-0.5 text-xs font-semibold text-[#065F46]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Signed</span>
              </span>
            ) : (
              <span className="no-wrap-control rounded bg-[#F1F5F9] px-2 py-0.5 text-xs font-semibold text-[#475569]">
                Pending
              </span>
            )}
          </div>

          <form onSubmit={handleFinanceSign} className="mt-3 space-y-3">
            <div>
              <label htmlFor="fin-signer-name" className="block text-xs font-semibold text-[#0F172A]">
                Finance Controller Name
              </label>
              <input
                id="fin-signer-name"
                type="text"
                value={finName}
                onChange={(e) => setFinName(e.target.value)}
                className="mt-1 w-full rounded border border-[#CBD5E1] px-3 py-1.5 text-xs text-[#0F172A]"
              />
            </div>
            <div>
              <label htmlFor="fin-signer-notes" className="block text-xs font-semibold text-[#0F172A]">
                Release Authorization Notes
              </label>
              <textarea
                id="fin-signer-notes"
                rows={2}
                value={finNotes}
                onChange={(e) => setFinNotes(e.target.value)}
                className="mt-1 w-full rounded border border-[#CBD5E1] px-3 py-1.5 text-xs text-[#0F172A]"
              />
            </div>
            {activeBatch.financeSignoff ? (
              <p className="font-mono text-[11px] text-[#065F46]">
                Signed by {activeBatch.financeSignoff.signerName} at{" "}
                {activeBatch.financeSignoff.signedAt.slice(0, 19).replace("T", " ")} UTC (Digest{" "}
                {activeBatch.financeSignoff.manifestSha256 === liveSha256 ? "matches" : "stale"}:{" "}
                {activeBatch.financeSignoff.manifestSha256.slice(0, 12)}...)
              </p>
            ) : null}
            <button
              type="submit"
              disabled={!canSignOff}
              className="no-wrap-control rounded bg-[#047857] px-4 py-2 text-xs font-semibold text-white hover:bg-[#065F46] disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#64748B]"
            >
              {activeBatch.financeSignoff
                ? "Update Finance Release"
                : "Authorize Bank Release"}
            </button>
          </form>
        </section>
      </div>

      {/* Printable A4 Audit Report Sheet */}
      <article className="print-only-full rounded-md border border-[#CBD5E1] bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#0F172A] pb-4">
          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">
              PayrollGuard Pre-Close Sign-Off Audit Report
            </h2>
            <p className="mt-0.5 text-xs text-[#475569]">
              {activeBatch.name} / {activeBatch.periodStartDate} to{" "}
              {activeBatch.periodEndDate}
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold text-[#0F172A]">
              Status: {summary.gateStatus}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-[#475569]">
              SHA-256: {liveSha256}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div className="rounded border border-[#E2E8F0] p-2.5">
            <span className="text-[#475569]">Employees Audited</span>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
              {summary.totalEmployees}
            </p>
          </div>
          <div className="rounded border border-[#E2E8F0] p-2.5">
            <span className="text-[#475569]">Released Net (EUR eq.)</span>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#047857]">
              {formatMoneyFromCents(summary.releasedNetEurCents, "EUR")}
            </p>
          </div>
          <div className="rounded border border-[#E2E8F0] p-2.5">
            <span className="text-[#475569]">Held Rows / Net</span>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#B45309]">
              {summary.heldCount} ({formatMoneyFromCents(summary.heldNetEurCents, "EUR")})
            </p>
          </div>
          <div className="rounded border border-[#E2E8F0] p-2.5">
            <span className="text-[#475569]">Active Blockers</span>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
              {summary.activeBlockersCount}
            </p>
          </div>
        </div>

        <div className="mt-5">
          <h3 className="text-xs font-semibold text-[#0F172A]">
            Currency Release Breakdown
          </h3>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#CBD5E1] text-[11px] text-[#475569]">
                  <th className="py-1.5 pr-3">Currency</th>
                  <th className="py-1.5 pr-3 text-right">Rows</th>
                  <th className="py-1.5 pr-3 text-right">Total Gross</th>
                  <th className="py-1.5 pr-3 text-right">Released Net</th>
                  <th className="py-1.5 text-right">Held Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] font-mono tabular-nums">
                {summary.currencyTotals.map((ct) => (
                  <tr key={ct.currency}>
                    <td className="py-1.5 pr-3 font-semibold">{ct.currency}</td>
                    <td className="py-1.5 pr-3 text-right">{ct.rowCount}</td>
                    <td className="py-1.5 pr-3 text-right">
                      {formatMoneyFromCents(ct.grossCents, ct.currency)}
                    </td>
                    <td className="py-1.5 pr-3 text-right text-[#047857]">
                      {formatMoneyFromCents(ct.releasedNetCents, ct.currency)}
                    </td>
                    <td className="py-1.5 text-right text-[#B45309]">
                      {formatMoneyFromCents(ct.heldNetCents, ct.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-5">
          <h3 className="text-xs font-semibold text-[#0F172A]">
            Flagged Exception Register
          </h3>
          <div className="mt-2 divide-y divide-[#E2E8F0] border-t border-[#CBD5E1]">
            {summary.rows
              .filter((r) => r.findings.length > 0 || r.decision !== null)
              .map((row) => (
                <div key={row.employeeId} className="py-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#0F172A]">
                      {row.employeeId} - {row.fullName} ({row.department})
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {row.findings.map((f) => (
                        <SeverityBadge
                          key={f.id}
                          severity={f.severity}
                          label={formatRuleLabel(f.ruleCode)}
                        />
                      ))}
                      {row.decision ? (
                        <SeverityBadge
                          severity={
                            row.decision.status === "HOLD_FROM_BATCH"
                              ? "HELD"
                              : "APPROVED_EXCEPTION"
                          }
                        />
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-[#334155]">
                    Net: {formatMoneyFromCents(row.current.netCents, row.currency)} | IBAN:{" "}
                    {workspace.maskIbans ? row.iban.masked : row.iban.normalized}
                  </p>
                  {row.decision ? (
                    <p className="mt-1 text-[11px] text-[#334155]">
                      Decision: {row.decision.status} by {row.decision.reviewerName} (
                      &quot;{row.decision.reason}&quot;)
                    </p>
                  ) : null}
                </div>
              ))}
          </div>
        </div>
      </article>
    </div>
  );
}
