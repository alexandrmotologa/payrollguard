"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FileSpreadsheet,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { ActionLoader } from "@/components/shared/ActionLoader";
import { RowDecisionControls } from "@/components/shared/RowDecisionControls";
import {
  formatRuleLabel,
  GateStatusBadge,
  SeverityBadge,
} from "@/components/shared/StatusBadge";
import {
  MAX_CSV_BYTES,
  parseHrEventsCsv,
  parsePayrollLedgerCsv,
  serializeHrEventsToCsv,
  serializeLedgerRowsToCsv,
} from "@/lib/domain/csv-parser";
import { formatMoneyFromCents } from "@/lib/domain/reconciler";
import { usePayrollGuard } from "@/lib/storage/store";
import type { AiBatchBrief, ReconciledEmployeeResult } from "@/lib/storage/types";
import { triggerBrowserDownload } from "@/lib/utils/download";

type FilterTab = "ALL" | "BLOCKER" | "WARNING" | "VERIFIED" | "HELD" | "APPROVED";

export default function AuditWorkbenchPage() {
  const {
    workspace,
    activeBatch,
    summary,
    setActiveBatch,
    importBatch,
    saveAiBrief,
    queueOutbox,
    clientSettings,
    notify,
  } = usePayrollGuard();

  const [showIntake, setShowIntake] = useState(false);
  const [batchName, setBatchName] = useState("");
  const [periodLabel, setPeriodLabel] = useState("");
  const [periodStartDate, setPeriodStartDate] = useState("2026-10-01");
  const [periodEndDate, setPeriodEndDate] = useState("2026-10-31");
  const [currentCsvFile, setCurrentCsvFile] = useState<File | null>(null);
  const [priorCsvFile, setPriorCsvFile] = useState<File | null>(null);
  const [hrEventsFile, setHrEventsFile] = useState<File | null>(null);
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const currentFileRef = useRef<HTMLInputElement>(null);
  const priorFileRef = useRef<HTMLInputElement>(null);
  const hrFileRef = useRef<HTMLInputElement>(null);

  const [filterTab, setFilterTab] = useState<FilterTab>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [drawerEmployeeId, setDrawerEmployeeId] = useState<string | null>(null);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summary.rows.filter((row) => {
      if (filterTab === "BLOCKER" && row.highestSeverity !== "BLOCKER") return false;
      if (filterTab === "WARNING" && row.highestSeverity !== "WARNING") return false;
      if (filterTab === "VERIFIED" && row.highestSeverity !== "VERIFIED") return false;
      if (filterTab === "HELD" && row.decision?.status !== "HOLD_FROM_BATCH") return false;
      if (filterTab === "APPROVED" && row.decision?.status !== "APPROVED_EXCEPTION") return false;

      if (!q) return true;
      return (
        row.employeeId.toLowerCase().includes(q) ||
        row.fullName.toLowerCase().includes(q) ||
        row.department.toLowerCase().includes(q) ||
        row.iban.normalized.toLowerCase().includes(q)
      );
    });
  }, [summary.rows, filterTab, searchQuery]);

  const drawerRow: ReconciledEmployeeResult | null = useMemo(
    () => summary.rows.find((r) => r.employeeId === drawerEmployeeId) ?? null,
    [summary.rows, drawerEmployeeId]
  );

  useEffect(() => {
    if (!drawerRow) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setDrawerEmployeeId(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerRow]);

  function resetIntakeForm() {
    setBatchName("");
    setPeriodLabel("");
    setCurrentCsvFile(null);
    setPriorCsvFile(null);
    setHrEventsFile(null);
    setIntakeError(null);
    if (currentFileRef.current) currentFileRef.current.value = "";
    if (priorFileRef.current) priorFileRef.current.value = "";
    if (hrFileRef.current) hrFileRef.current.value = "";
  }

  async function readAndCheckFile(file: File): Promise<string> {
    if (file.size > MAX_CSV_BYTES) {
      throw new Error(`'${file.name}' exceeds the 5 MB CSV limit.`);
    }
    return await file.text();
  }

  async function handleCsvImport(e: React.FormEvent) {
    e.preventDefault();
    setIntakeError(null);

    if (!currentCsvFile) {
      setIntakeError("Select a Current Payroll CSV file to run reconciliation.");
      return;
    }

    setIsImporting(true);
    try {
      const currentText = await readAndCheckFile(currentCsvFile);
      const currentRows = parsePayrollLedgerCsv(currentText);

      const priorRows = priorCsvFile
        ? parsePayrollLedgerCsv(await readAndCheckFile(priorCsvFile))
        : [];

      const hrEvents = hrEventsFile
        ? parseHrEventsCsv(await readAndCheckFile(hrEventsFile))
        : [];

      importBatch({
        name: batchName.trim() || `Imported Close (${periodLabel.trim() || periodStartDate})`,
        periodLabel: periodLabel.trim() || `${periodStartDate} to ${periodEndDate}`,
        periodStartDate,
        periodEndDate,
        currentRows,
        priorRows,
        hrEvents,
      });

      resetIntakeForm();
      setShowIntake(false);
    } catch (err) {
      setIntakeError(err instanceof Error ? err.message : "Failed to parse CSV files.");
    } finally {
      setIsImporting(false);
    }
  }

  function handleDownloadTemplates() {
    triggerBrowserDownload(
      `${activeBatch.id}-current-payroll.csv`,
      serializeLedgerRowsToCsv(activeBatch.currentRows),
      "text/csv;charset=utf-8"
    );
    triggerBrowserDownload(
      `${activeBatch.id}-prior-payroll.csv`,
      serializeLedgerRowsToCsv(activeBatch.priorRows),
      "text/csv;charset=utf-8"
    );
    triggerBrowserDownload(
      `${activeBatch.id}-hr-events.csv`,
      serializeHrEventsToCsv(activeBatch.hrEvents),
      "text/csv;charset=utf-8"
    );
    notify("info", "Sample CSV pack downloaded", "3 RFC-4180 CSV templates exported.");
  }

  async function handleGenerateAiBrief() {
    setIsGeneratingAi(true);
    try {
      const res = await fetch("/api/ai/explain-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batch: activeBatch,
          rules: workspace.rules,
          provider: clientSettings.aiProvider,
          byokApiKey: clientSettings.byokApiKey || undefined,
        }),
      });
      const data = (await res.json()) as {
        brief?: AiBatchBrief;
        fallbackUsed?: boolean;
        rateLimited?: boolean;
        notice?: string;
        error?: string;
      };
      if (!res.ok || !data.brief) {
        notify("error", "Brief generation failed", data.error || `HTTP ${res.status}`);
        return;
      }
      saveAiBrief(data.brief);
      if (data.rateLimited) {
        notify("warning", "Rate limit reached", data.notice);
      } else if (data.fallbackUsed) {
        notify(
          "info",
          "Deterministic brief generated",
          "Upstream LLM unavailable; Finance deterministic explainer used."
        );
      } else {
        notify(
          "success",
          "Batch audit brief ready",
          `Generated via ${data.brief.provider} (${data.brief.model}).`
        );
      }
    } catch (err) {
      notify(
        "error",
        "Request error",
        err instanceof Error ? err.message : "Network error"
      );
    } finally {
      setIsGeneratingAi(false);
    }
  }

  const counts = useMemo(() => {
    return {
      ALL: summary.rows.length,
      BLOCKER: summary.rows.filter((r) => r.highestSeverity === "BLOCKER").length,
      WARNING: summary.rows.filter((r) => r.highestSeverity === "WARNING").length,
      VERIFIED: summary.rows.filter((r) => r.highestSeverity === "VERIFIED").length,
      HELD: summary.rows.filter((r) => r.decision?.status === "HOLD_FROM_BATCH").length,
      APPROVED: summary.rows.filter((r) => r.decision?.status === "APPROVED_EXCEPTION").length,
    };
  }, [summary.rows]);

  return (
    <div className="space-y-4">
      {/* Workbench Header Bar */}
      <div className="flex flex-col gap-3 rounded-md border border-[#E2E8F0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-base font-semibold text-[#0F172A]">
              Batch Reconciliation Workbench
            </h1>
            <GateStatusBadge status={summary.gateStatus} />
          </div>
          <p className="mt-1 text-xs text-[#475569]">
            {activeBatch.name} ({activeBatch.periodStartDate} to {activeBatch.periodEndDate})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Switch payroll scenario"
            value={activeBatch.id}
            onChange={(e) => setActiveBatch(e.target.value)}
            className="min-w-0 max-w-full truncate rounded border border-[#64748B] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0F172A]"
          >
            {workspace.batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowIntake((v) => !v)}
            className="no-wrap-control inline-flex items-center gap-1.5 rounded border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            <Upload className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
            <span>{showIntake ? "Close CSV Intake" : "Upload CSV Batch"}</span>
          </button>

          <button
            type="button"
            onClick={handleGenerateAiBrief}
            disabled={isGeneratingAi}
            className="no-wrap-control inline-flex items-center gap-1.5 rounded bg-[#1D4ED8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isGeneratingAi ? "Analyzing..." : "Generate Audit Brief"}</span>
          </button>
        </div>
      </div>

      {/* Clean CSV Intake Panel */}
      {showIntake ? (
        <section
          aria-labelledby="csv-intake-heading"
          className="rounded-md border border-[#CBD5E1] bg-white p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
              <h2 id="csv-intake-heading" className="text-sm font-semibold text-[#0F172A]">
                RFC-4180 Payroll CSV Intake (max 5 MB, 2,000 rows per file)
              </h2>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplates}
              className="no-wrap-control inline-flex items-center gap-1.5 rounded border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9]"
            >
              <Download className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
              <span>Download Sample CSVs</span>
            </button>
          </div>

          <form onSubmit={handleCsvImport} className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="intake-batch-name" className="block text-xs font-semibold text-[#0F172A]">
                  Batch Name
                </label>
                <input
                  id="intake-batch-name"
                  type="text"
                  value={batchName}
                  onChange={(e) => setBatchName(e.target.value)}
                  placeholder="October 2026 Close"
                  className="mt-1 w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs text-[#0F172A]"
                />
              </div>
              <div>
                <label htmlFor="intake-period-label" className="block text-xs font-semibold text-[#0F172A]">
                  Period Label
                </label>
                <input
                  id="intake-period-label"
                  type="text"
                  value={periodLabel}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  placeholder="October 2026"
                  className="mt-1 w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs text-[#0F172A]"
                />
              </div>
              <div>
                <label htmlFor="intake-start-date" className="block text-xs font-semibold text-[#0F172A]">
                  Period Start Date
                </label>
                <input
                  id="intake-start-date"
                  type="date"
                  value={periodStartDate}
                  onChange={(e) => setPeriodStartDate(e.target.value)}
                  className="mt-1 w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono text-xs text-[#0F172A]"
                />
              </div>
              <div>
                <label htmlFor="intake-end-date" className="block text-xs font-semibold text-[#0F172A]">
                  Period End Date
                </label>
                <input
                  id="intake-end-date"
                  type="date"
                  value={periodEndDate}
                  onChange={(e) => setPeriodEndDate(e.target.value)}
                  className="mt-1 w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono text-xs text-[#0F172A]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <label htmlFor="file-current-csv" className="block text-xs font-semibold text-[#0F172A]">
                  Current Payroll CSV (Required)
                </label>
                <input
                  ref={currentFileRef}
                  id="file-current-csv"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => setCurrentCsvFile(e.target.files?.[0] ?? null)}
                  className="mt-1.5 block w-full text-xs text-[#334155]"
                />
              </div>
              <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <label htmlFor="file-prior-csv" className="block text-xs font-semibold text-[#0F172A]">
                  Prior Month Ledger CSV (Optional)
                </label>
                <input
                  ref={priorFileRef}
                  id="file-prior-csv"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => setPriorCsvFile(e.target.files?.[0] ?? null)}
                  className="mt-1.5 block w-full text-xs text-[#334155]"
                />
              </div>
              <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <label htmlFor="file-hr-csv" className="block text-xs font-semibold text-[#0F172A]">
                  HR Lifecycle Events CSV (Optional)
                </label>
                <input
                  ref={hrFileRef}
                  id="file-hr-csv"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => setHrEventsFile(e.target.files?.[0] ?? null)}
                  className="mt-1.5 block w-full text-xs text-[#334155]"
                />
              </div>
            </div>

            {intakeError ? (
              <p className="rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]" role="alert">
                {intakeError}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2">
              {isImporting ? <ActionLoader label="Validating CSVs..." /> : null}
              <button
                type="button"
                onClick={resetIntakeForm}
                className="no-wrap-control rounded border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
              >
                Clear Files
              </button>
              <button
                type="submit"
                disabled={isImporting}
                className="no-wrap-control rounded bg-[#1D4ED8] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60"
              >
                Run Deterministic Audit
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {/* AI Batch Brief Panel */}
      {isGeneratingAi || activeBatch.aiBrief ? (
        <section
          aria-label="AI Audit Brief"
          className="rounded-md border border-[#BFDBFE] bg-white p-4"
        >
          {isGeneratingAi ? (
            <ActionLoader label="Generating Finance & HR root-cause brief..." />
          ) : activeBatch.aiBrief ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2.5">
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    Executive Variance Brief
                  </h2>
                  <p className="font-mono text-[11px] text-[#475569]">
                    Source: {activeBatch.aiBrief.provider} ({activeBatch.aiBrief.model})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    queueOutbox({
                      channel: "email",
                      recipient: "hr-ops@company.internal",
                      subject: `Clarification Request: ${activeBatch.name}`,
                      body: activeBatch.aiBrief!.hrClarificationDraft,
                    })
                  }
                  className="no-wrap-control rounded border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9]"
                >
                  Queue HR Draft to Outbox
                </button>
              </div>
              <p className="text-xs leading-relaxed text-[#0F172A]">
                {activeBatch.aiBrief.executiveSummary}
              </p>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div>
                  <h3 className="text-xs font-semibold text-[#0F172A]">Priority Actions</h3>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#334155]">
                    {activeBatch.aiBrief.priorityActions.map((act, idx) => (
                      <li key={idx}>{act}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-[#0F172A]">
                    HR Clarification Draft
                  </h3>
                  <pre className="mt-1.5 max-h-36 overflow-y-auto whitespace-pre-wrap rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 font-mono text-[11px] text-[#334155]">
                    {activeBatch.aiBrief.hrClarificationDraft}
                  </pre>
                </div>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Filter Pills + Search */}
      <div className="flex flex-col gap-3 rounded-md border border-[#E2E8F0] bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["ALL", "All Rows"],
              ["BLOCKER", "Blockers"],
              ["WARNING", "Warnings"],
              ["VERIFIED", "Verified"],
              ["HELD", "Held"],
              ["APPROVED", "Approved"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterTab(key)}
              className={`no-wrap-control rounded border px-2.5 py-1 text-xs font-semibold transition-colors ${
                filterTab === key
                  ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                  : "border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9]"
              }`}
            >
              {label} ({counts[key]})
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#64748B]"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Filter employees by name, ID, department, or IBAN"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search ID, name, dept, IBAN..."
            className="w-full rounded border border-[#CBD5E1] bg-white py-1.5 pl-8 pr-3 text-xs text-[#0F172A] placeholder:text-[#64748B]"
          />
        </div>
      </div>

      {/* Desktop Ledger Table + Mobile/Tablet Card List */}
      <section className="min-w-0 overflow-hidden rounded-md border border-[#E2E8F0] bg-white">
        <div className="hidden w-full overflow-x-auto lg:block">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                <th className="px-3.5 py-2.5">Employee</th>
                <th className="px-3.5 py-2.5">Dept</th>
                <th className="px-3.5 py-2.5">IBAN</th>
                <th className="px-3.5 py-2.5 text-right">Prior Net</th>
                <th className="px-3.5 py-2.5 text-right">Current Net</th>
                <th className="px-3.5 py-2.5 text-right">Net Delta</th>
                <th className="px-3.5 py-2.5">Findings</th>
                <th className="px-3.5 py-2.5">Gate Status</th>
                <th className="px-3.5 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filteredRows.map((row) => (
                <tr key={row.employeeId} className="hover:bg-[#F8FAFC]">
                  <td className="px-3.5 py-2.5">
                    <div className="font-semibold text-[#0F172A]">{row.fullName}</div>
                    <div className="font-mono text-[11px] text-[#475569]">
                      {row.employeeId}
                    </div>
                  </td>
                  <td className="px-3.5 py-2.5 text-[#334155]">{row.department}</td>
                  <td className="px-3.5 py-2.5 font-mono text-[11px] tabular-nums text-[#334155]">
                    {workspace.maskIbans ? row.iban.masked : row.iban.normalized || "MISSING"}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#475569]">
                    {row.prior
                      ? formatMoneyFromCents(row.prior.netCents, row.currency)
                      : "New"}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#0F172A]">
                    {formatMoneyFromCents(row.current.netCents, row.currency)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#0F172A]">
                    {row.netDeltaCents >= 0 ? "+" : ""}
                    {formatMoneyFromCents(row.netDeltaCents, row.currency)}
                  </td>
                  <td className="px-3.5 py-2.5">
                    {row.findings.length === 0 ? (
                      <span className="text-[#475569]">None</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {row.findings.map((f) => (
                          <SeverityBadge
                            key={f.id}
                            severity={f.severity}
                            label={formatRuleLabel(f.ruleCode)}
                          />
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5">
                    {row.decision?.status === "HOLD_FROM_BATCH" ? (
                      <SeverityBadge severity="HELD" />
                    ) : row.decision?.status === "APPROVED_EXCEPTION" ? (
                      <SeverityBadge severity="APPROVED_EXCEPTION" />
                    ) : (
                      <SeverityBadge severity={row.highestSeverity} />
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => setDrawerEmployeeId(row.employeeId)}
                      className="no-wrap-control rounded border border-[#64748B] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9]"
                    >
                      Inspect<span className="sr-only"> {row.fullName}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile & Tablet Cards */}
        <div className="divide-y divide-[#E2E8F0] lg:hidden">
          {filteredRows.map((row) => (
            <div key={row.employeeId} className="space-y-2 p-3.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#0F172A]">{row.fullName}</p>
                  <p className="font-mono text-[11px] text-[#475569]">
                    {row.employeeId} / {row.department}
                  </p>
                </div>
                {row.decision?.status === "HOLD_FROM_BATCH" ? (
                  <SeverityBadge severity="HELD" />
                ) : row.decision?.status === "APPROVED_EXCEPTION" ? (
                  <SeverityBadge severity="APPROVED_EXCEPTION" />
                ) : (
                  <SeverityBadge severity={row.highestSeverity} />
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                <span>
                  Net: {formatMoneyFromCents(row.current.netCents, row.currency)}
                </span>
                <span>
                  Delta: {row.netDeltaCents >= 0 ? "+" : ""}
                  {formatMoneyFromCents(row.netDeltaCents, row.currency)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerEmployeeId(row.employeeId)}
                className="no-wrap-control w-full rounded border border-[#64748B] bg-[#F8FAFC] py-1.5 text-xs font-semibold text-[#0F172A]"
              >
                Inspect & Decide<span className="sr-only"> {row.fullName}</span>
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Row Inspection Drawer Modal */}
      {drawerRow ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerEmployeeId(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Inspect ${drawerRow.fullName}`}
            className="h-full w-full max-w-xl overflow-y-auto border-l border-[#CBD5E1] bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
              <div>
                <h2 className="text-base font-semibold text-[#0F172A]">
                  {drawerRow.fullName}
                </h2>
                <p className="font-mono text-xs text-[#475569]">
                  {drawerRow.employeeId} / {drawerRow.department} /{" "}
                  {workspace.maskIbans ? drawerRow.iban.masked : drawerRow.iban.normalized}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerEmployeeId(null)}
                className="rounded p-1 text-[#475569] hover:bg-[#F1F5F9]"
                aria-label="Close inspection drawer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                  <span className="text-[#475569]">Contract Base</span>
                  <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#0F172A]">
                    {formatMoneyFromCents(drawerRow.current.contractBaseCents, drawerRow.currency)}
                  </p>
                </div>
                <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                  <span className="text-[#475569]">Base Paid</span>
                  <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#0F172A]">
                    {formatMoneyFromCents(drawerRow.current.basePaidCents, drawerRow.currency)}
                  </p>
                </div>
                <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                  <span className="text-[#475569]">Bonus + Overtime + Comm</span>
                  <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#0F172A]">
                    {formatMoneyFromCents(
                      drawerRow.current.bonusCents +
                        drawerRow.current.overtimeCents +
                        drawerRow.current.commissionCents,
                      drawerRow.currency
                    )}
                  </p>
                </div>
                <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                  <span className="text-[#475569]">Worked / Period Days</span>
                  <p className="mt-0.5 font-mono font-semibold tabular-nums text-[#0F172A]">
                    {drawerRow.workedBusinessDays} / {drawerRow.periodBusinessDays}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#0F172A]">
                  Audit Findings ({drawerRow.findings.length})
                </h3>
                {drawerRow.findings.length === 0 ? (
                  <p className="rounded border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs text-[#065F46]">
                    No violations detected on this employee row.
                  </p>
                ) : (
                  drawerRow.findings.map((f) => (
                    <div
                      key={f.id}
                      className={`rounded border p-3 text-xs ${
                        f.severity === "BLOCKER"
                          ? "border-[#FECACA] bg-[#FEF2F2]"
                          : "border-[#FDE68A] bg-[#FFFBEB]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0F172A]">{f.title}</span>
                        <SeverityBadge
                          severity={f.severity}
                          label={formatRuleLabel(f.ruleCode)}
                        />
                      </div>
                      <p className="mt-1 text-[#334155]">{f.detail}</p>
                    </div>
                  ))
                )}
              </div>

              <RowDecisionControls
                key={`${drawerRow.employeeId}-${drawerRow.decision?.decidedAt ?? "none"}`}
                row={drawerRow}
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
