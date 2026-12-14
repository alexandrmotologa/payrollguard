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
  const [form, setForm] = useState<AuditRulesConfig>(initialRules);
  const [holidaysInput, setHolidaysInput] = useState(
    initialRules.publicHolidays.join(", ")
  );
  const [formError, setFormError] = useState<string | null>(null);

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

    if (form.warningVarianceThreshold >= form.varianceThreshold) {
      setFormError(
        "Warning variance threshold must be strictly lower than the blocker variance threshold."
      );
      return;
    }

    onSave({
      ...form,
      publicHolidays: parsedHolidays,
    });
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
            value={Math.round(form.varianceThreshold * 100)}
            onChange={(e) =>
              setForm((p) => ({
                ...p,
                varianceThreshold: Math.max(0.05, Math.min(0.3, Number(e.target.value) / 100)),
              }))
            }
            className="mt-1.5 w-full rounded border border-[#CBD5E1] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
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
            value={Math.round(form.warningVarianceThreshold * 100)}
            onChange={(e) =>
              setForm((p) => ({
                ...p,
                warningVarianceThreshold: Math.max(
                  0.02,
                  Math.min(0.2, Number(e.target.value) / 100)
                ),
              }))
            }
            className="mt-1.5 w-full rounded border border-[#CBD5E1] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
          />
          <p className="mt-1 text-[11px] text-[#475569]">
            Flags rows between warning band and blocker threshold.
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
            value={form.prorataToleranceCents}
            onChange={(e) =>
              setForm((p) => ({
                ...p,
                prorataToleranceCents: Math.max(
                  0,
                  Math.min(5000, Math.round(Number(e.target.value)))
                ),
              }))
            }
            className="mt-1.5 w-full rounded border border-[#CBD5E1] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
          />
          <p className="mt-1 text-[11px] text-[#475569]">
            Default 50 cents (0.50 currency units) rounding tolerance.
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
            value={form.oteCapMultiplier}
            onChange={(e) =>
              setForm((p) => ({
                ...p,
                oteCapMultiplier: Math.max(1.0, Math.min(5.0, Number(e.target.value))),
              }))
            }
            className="mt-1.5 w-full rounded border border-[#CBD5E1] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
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
            value={Math.round(form.overtimeSpikeMultiplier * 100)}
            onChange={(e) =>
              setForm((p) => ({
                ...p,
                overtimeSpikeMultiplier: Math.max(
                  0.05,
                  Math.min(1.0, Number(e.target.value) / 100)
                ),
              }))
            }
            className="mt-1.5 w-full rounded border border-[#CBD5E1] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
          />
          <p className="mt-1 text-[11px] text-[#475569]">
            Flags overtime exceeding this percentage of contract base without an OVERTIME event.
          </p>
        </div>

        <div>
          <label
            htmlFor="rule-business-days"
            className="block text-xs font-semibold text-[#0F172A]"
          >
            Period Business Days
          </label>
          <input
            id="rule-business-days"
            type="number"
            min={15}
            max={25}
            step={1}
            value={form.periodBusinessDays}
            onChange={(e) =>
              setForm((p) => ({
                ...p,
                periodBusinessDays: Math.max(
                  15,
                  Math.min(25, Math.round(Number(e.target.value)))
                ),
              }))
            }
            className="mt-1.5 w-full rounded border border-[#CBD5E1] px-3 py-2 font-mono text-xs tabular-nums text-[#0F172A]"
          />
          <p className="mt-1 text-[11px] text-[#475569]">
            Denominator for mid-month joiner/exit pro-rata and unpaid leave formulas.
          </p>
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
            className="mt-1.5 w-full rounded border border-[#CBD5E1] px-3 py-2 font-mono text-xs text-[#0F172A]"
          />
        </div>

        <div>
          <p className="text-xs font-semibold text-[#0F172A]">
            FX Normalization Rates to EUR (Batch KPI Summary)
          </p>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {(["USD", "GBP", "RON"] as const).map((ccy) => (
              <div key={ccy}>
                <label
                  htmlFor={`fx-${ccy}`}
                  className="block font-mono text-[11px] text-[#475569]"
                >
                  1 {ccy} to EUR
                </label>
                <input
                  id={`fx-${ccy}`}
                  type="number"
                  step="0.001"
                  min="0.01"
                  value={form.fxRatesToEur[ccy]}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      fxRatesToEur: {
                        ...p.fxRatesToEur,
                        [ccy]: Math.max(0.01, Number(e.target.value)),
                      },
                    }))
                  }
                  className="mt-1 w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#0F172A]"
                />
              </div>
            ))}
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
          className="no-wrap-control inline-flex items-center gap-1.5 rounded border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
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
