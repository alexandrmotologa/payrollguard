"use client";

import React, { useState } from "react";
import { RotateCcw, Save } from "lucide-react";
import { DEFAULT_AUDIT_RULES } from "@/lib/data/seed";
import { usePayrollGuard } from "@/lib/storage/store";
import type { AuditRulesConfig } from "@/lib/storage/types";

function AuditRulesForm({
  initialRules,
  onSave,
  onReset,
}: {
  initialRules: AuditRulesConfig;
  onSave: (rules: AuditRulesConfig) => void;
  onReset: () => void;
}) {
  const [variancePct, setVariancePct] = useState(
    String(Math.round(initialRules.varianceThreshold * 100))
  );
  const [warningPct, setWarningPct] = useState(
    String(Math.round(initialRules.warningVarianceThreshold * 100))
  );
  const [reconciliationCents, setReconciliationCents] = useState(
    String(initialRules.reconciliationToleranceCents)
  );
  const [prorataCents, setProrataCents] = useState(
    String(initialRules.prorataToleranceCents)
  );
  const [oteMultiplier, setOteMultiplier] = useState(
    String(initialRules.oteCapMultiplier)
  );
  const [overtimePct, setOvertimePct] = useState(
    String(Math.round(initialRules.overtimeSpikeMultiplier * 100))
  );
  const [periodMode, setPeriodMode] = useState<"auto" | "fixed">(
    initialRules.periodBusinessDaysMode
  );
  const [periodDays, setPeriodDays] = useState(
    String(initialRules.periodBusinessDays)
  );
  const [holidaysInput, setHolidaysInput] = useState(
    initialRules.publicHolidays.join(", ")
  );
  const [fxUsd, setFxUsd] = useState(String(initialRules.fxRatesToEur.USD));
  const [fxGbp, setFxGbp] = useState(String(initialRules.fxRatesToEur.GBP));
  const [fxRon, setFxRon] = useState(String(initialRules.fxRatesToEur.RON));
  const [defaultMaskIbans, setDefaultMaskIbans] = useState(
    initialRules.defaultMaskIbans
  );
  const [formError, setFormError] = useState<string | null>(null);

  function parseNum(raw: string, label: string, min: number, max: number): number {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) {
      throw new Error(`${label} must be between ${min} and ${max}.`);
    }
    return n;
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const parsedHolidays = holidaysInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const h of parsedHolidays) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(h)) {
        setFormError(`Holiday '${h}' must follow YYYY-MM-DD format.`);
        return;
      }
    }

    try {
      const varianceThreshold = parseNum(variancePct, "Net variance blocker (%)", 5, 30) / 100;
      const warningVarianceThreshold =
        parseNum(warningPct, "Moderate variance warning (%)", 2, 20) / 100;

      if (warningVarianceThreshold >= varianceThreshold) {
        setFormError(
          "Warning variance threshold must be strictly lower than the blocker variance threshold."
        );
        return;
      }

      const reconciliationToleranceCents = Math.round(
        parseNum(reconciliationCents, "Reconciliation event tolerance (cents)", 0, 10000)
      );
      const prorataToleranceCents = Math.round(
        parseNum(prorataCents, "Pro-rata tolerance (cents)", 0, 5000)
      );
      const oteCapMultiplier = parseNum(oteMultiplier, "OTE commission cap multiplier", 1.0, 5.0);
      const overtimeSpikeMultiplier =
        parseNum(overtimePct, "Overtime spike warning (%)", 5, 100) / 100;
      const periodBusinessDays = Math.round(
        parseNum(periodDays, "Fixed period business days", 15, 25)
      );
      const usdRate = parseNum(fxUsd, "USD to EUR FX rate", 0.01, 10);
      const gbpRate = parseNum(fxGbp, "GBP to EUR FX rate", 0.01, 10);
      const ronRate = parseNum(fxRon, "RON to EUR FX rate", 0.01, 10);

      onSave({
        varianceThreshold,
        warningVarianceThreshold,
        reconciliationToleranceCents,
        prorataToleranceCents,
        oteCapMultiplier,
        overtimeSpikeMultiplier,
        periodBusinessDaysMode: periodMode,
        periodBusinessDays,
        publicHolidays: parsedHolidays,
        fxRatesToEur: {
          EUR: 1.0,
          USD: usdRate,
          GBP: gbpRate,
          RON: ronRate,
        },
        defaultMaskIbans,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Invalid rule configuration.");
    }
  }

  return (
    <form
      onSubmit={handleSave}
      className="space-y-5 rounded-md border border-[#E2E8F0] bg-white p-5"
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <div>
          <label
            htmlFor="rule-variance-blocker"
            className="block text-xs font-semibold text-[#0F172A]"
          >
            Net Variance Blocker Threshold (%)
          </label>
          <input
            id="rule-variance-blocker"
            type="number"
            min={5}
            max={30}
            step={1}
            value={variancePct}
            onChange={(e) => setVariancePct(e.target.value)}
            className="mt-1.5 w-full rounded border border-[#64748B] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
          />
          <p className="mt-1 text-[11px] text-[#475569]">
            Range 5% to 30%. Default 15% without matching HR lifecycle event.
          </p>
        </div>

        <div>
          <label
            htmlFor="rule-variance-warning"
            className="block text-xs font-semibold text-[#0F172A]"
          >
            Moderate Variance Warning (%)
          </label>
          <input
            id="rule-variance-warning"
            type="number"
            min={2}
            max={20}
            step={1}
            value={warningPct}
            onChange={(e) => setWarningPct(e.target.value)}
            className="mt-1.5 w-full rounded border border-[#64748B] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
          />
          <p className="mt-1 text-[11px] text-[#475569]">
            Range 2% to 20%. Flags rows below the blocker threshold.
          </p>
        </div>

        <div>
          <label
            htmlFor="rule-reconcile-cents"
            className="block text-xs font-semibold text-[#0F172A]"
          >
            Reconciliation Event Tolerance (Cents)
          </label>
          <input
            id="rule-reconcile-cents"
            type="number"
            min={0}
            max={10000}
            step={10}
            value={reconciliationCents}
            onChange={(e) => setReconciliationCents(e.target.value)}
            className="mt-1.5 w-full rounded border border-[#64748B] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
          />
          <p className="mt-1 text-[11px] text-[#475569]">
            Default 100 cents (1.00 unit) tolerance when matching HR event delta.
          </p>
        </div>

        <div>
          <label
            htmlFor="rule-prorata-cents"
            className="block text-xs font-semibold text-[#0F172A]"
          >
            Pro-Rata Tolerance (Cents)
          </label>
          <input
            id="rule-prorata-cents"
            type="number"
            min={0}
            max={5000}
            step={10}
            value={prorataCents}
            onChange={(e) => setProrataCents(e.target.value)}
            className="mt-1.5 w-full rounded border border-[#64748B] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
          />
          <p className="mt-1 text-[11px] text-[#475569]">
            Default 50 cents (0.50 units) tolerance on pro-rata and gross sum checks.
          </p>
        </div>

        <div>
          <label
            htmlFor="rule-ote-multiplier"
            className="block text-xs font-semibold text-[#0F172A]"
          >
            OTE Commission Cap Multiplier
          </label>
          <input
            id="rule-ote-multiplier"
            type="number"
            min={1.0}
            max={5.0}
            step={0.1}
            value={oteMultiplier}
            onChange={(e) => setOteMultiplier(e.target.value)}
            className="mt-1.5 w-full rounded border border-[#64748B] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
          />
          <p className="mt-1 text-[11px] text-[#475569]">
            Emits Warning when sales commission exceeds multiplier times OTE quota.
          </p>
        </div>

        <div>
          <label
            htmlFor="rule-overtime-pct"
            className="block text-xs font-semibold text-[#0F172A]"
          >
            Overtime Spike Warning (% of Base)
          </label>
          <input
            id="rule-overtime-pct"
            type="number"
            min={5}
            max={100}
            step={1}
            value={overtimePct}
            onChange={(e) => setOvertimePct(e.target.value)}
            className="mt-1.5 w-full rounded border border-[#64748B] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
          />
          <p className="mt-1 text-[11px] text-[#475569]">
            Flags overtime exceeding this percentage of contract base without an OVERTIME event.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 border-t border-[#E2E8F0] pt-4 md:grid-cols-2 lg:grid-cols-3">
        <div>
          <label
            htmlFor="rule-period-mode"
            className="block text-xs font-semibold text-[#0F172A]"
          >
            Period Business Days Calculation
          </label>
          <select
            id="rule-period-mode"
            value={periodMode}
            onChange={(e) => setPeriodMode(e.target.value as "auto" | "fixed")}
            className="mt-1.5 w-full rounded border border-[#64748B] bg-white px-3 py-2 text-xs text-[#0F172A]"
          >
            <option value="auto">Auto (Batch Calendar Minus Holidays)</option>
            <option value="fixed">Fixed Denominator Override</option>
          </select>
          <p className="mt-1 text-[11px] text-[#475569]">
            Auto adjusts both numerator and denominator when public holidays apply.
          </p>
        </div>

        <div>
          <label
            htmlFor="rule-business-days"
            className="block text-xs font-semibold text-[#0F172A]"
          >
            Fixed Period Business Days
          </label>
          <input
            id="rule-business-days"
            type="number"
            min={15}
            max={25}
            step={1}
            disabled={periodMode === "auto"}
            value={periodDays}
            onChange={(e) => setPeriodDays(e.target.value)}
            className="mt-1.5 w-full rounded border border-[#64748B] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A] disabled:bg-[#F1F5F9] disabled:text-[#64748B]"
          />
          <p className="mt-1 text-[11px] text-[#475569]">
            Active only when Fixed Denominator Override is selected (15 to 25).
          </p>
        </div>

        <div className="flex items-center justify-between rounded border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
          <div>
            <p className="text-xs font-semibold text-[#0F172A]">Default IBAN Masking</p>
            <p className="text-[11px] text-[#475569]">
              Masks middle IBAN characters in UI tables.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDefaultMaskIbans((v) => !v)}
            className={`no-wrap-control rounded border px-3 py-1.5 text-xs font-semibold ${
              defaultMaskIbans
                ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1E40AF]"
                : "border-[#64748B] bg-white text-[#334155]"
            }`}
          >
            {defaultMaskIbans ? "Masked" : "Full IBAN"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 border-t border-[#E2E8F0] pt-4 md:grid-cols-2">
        <div>
          <label
            htmlFor="rule-public-holidays"
            className="block text-xs font-semibold text-[#0F172A]"
          >
            Excluded Public Holidays (YYYY-MM-DD, comma-separated)
          </label>
          <input
            id="rule-public-holidays"
            type="text"
            value={holidaysInput}
            onChange={(e) => setHolidaysInput(e.target.value)}
            placeholder="2026-09-15, 2026-12-25"
            className="mt-1.5 w-full rounded border border-[#64748B] px-3 py-2 font-mono text-xs text-[#0F172A]"
          />
        </div>

        <div>
          <p className="text-xs font-semibold text-[#0F172A]">
            FX Normalization Rates to EUR (Batch KPI Summary)
          </p>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="fx-USD" className="block font-mono text-[11px] text-[#475569]">
                1 USD to EUR
              </label>
              <input
                id="fx-USD"
                type="number"
                step="0.001"
                min="0.01"
                value={fxUsd}
                onChange={(e) => setFxUsd(e.target.value)}
                className="mt-1 w-full rounded border border-[#64748B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#0F172A]"
              />
            </div>
            <div>
              <label htmlFor="fx-GBP" className="block font-mono text-[11px] text-[#475569]">
                1 GBP to EUR
              </label>
              <input
                id="fx-GBP"
                type="number"
                step="0.001"
                min="0.01"
                value={fxGbp}
                onChange={(e) => setFxGbp(e.target.value)}
                className="mt-1 w-full rounded border border-[#64748B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#0F172A]"
              />
            </div>
            <div>
              <label htmlFor="fx-RON" className="block font-mono text-[11px] text-[#475569]">
                1 RON to EUR
              </label>
              <input
                id="fx-RON"
                type="number"
                step="0.001"
                min="0.01"
                value={fxRon}
                onChange={(e) => setFxRon(e.target.value)}
                className="mt-1 w-full rounded border border-[#64748B] px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#0F172A]"
              />
            </div>
          </div>
        </div>
      </div>

      {formError ? (
        <p
          className="rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
          role="alert"
        >
          {formError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-4">
        <button
          type="button"
          onClick={onReset}
          className="no-wrap-control inline-flex items-center gap-1.5 rounded border border-[#64748B] bg-white px-3.5 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset Policy Defaults</span>
        </button>

        <button
          type="submit"
          className="no-wrap-control inline-flex items-center gap-1.5 rounded bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save & Reconcile Batch</span>
        </button>
      </div>
    </form>
  );
}

export default function AuditRulesPage() {
  const { workspace, updateRules, summary } = usePayrollGuard();
  const rulesKey = JSON.stringify(workspace.rules);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 rounded-md border border-[#E2E8F0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-base font-semibold text-[#0F172A]">
            Deterministic Audit Thresholds & Policy Rules
          </h1>
          <p className="mt-1 text-xs text-[#475569]">
            Adjusting thresholds immediately re-runs all 7 integrity checks and invalidates stale release signatures.
          </p>
        </div>
        <span className="font-mono text-xs tabular-nums text-[#334155]">
          Active Batch Blockers: {summary.activeBlockersCount}
        </span>
      </div>

      <AuditRulesForm
        key={rulesKey}
        initialRules={workspace.rules}
        onSave={updateRules}
        onReset={() => updateRules(DEFAULT_AUDIT_RULES)}
      />
    </div>
  );
}
