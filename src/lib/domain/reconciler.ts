import {
  AnomalyFinding,
  AuditRulesConfig,
  BatchReconciliationSummary,
  CurrencyCode,
  CurrencyTotalBreakdown,
  DuplicateIbanGroup,
  GateStatus,
  HrLifecycleEvent,
  PayrollBatch,
  PayrollLedgerRow,
  ReconciledEmployeeResult,
} from "../storage/types";
import { validateIban } from "./iban";

export function roundCents(value: number): number {
  return Math.round(value);
}

function parseIsoDateUtc(isoDate: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function countBusinessDaysInclusive(
  startIso: string,
  endIso: string,
  publicHolidays: string[] = []
): number {
  const start = parseIsoDateUtc(startIso);
  const end = parseIsoDateUtc(endIso);
  if (!start || !end || end < start) return 0;

  const holidaySet = new Set(publicHolidays);
  let count = 0;
  const cursor = new Date(start.getTime());

  while (cursor <= end) {
    const day = cursor.getUTCDay();
    const iso = cursor.toISOString().slice(0, 10);
    if (day !== 0 && day !== 6 && !holidaySet.has(iso)) {
      count++;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return count;
}

export function convertCentsToEur(
  cents: number,
  currency: CurrencyCode,
  fxRatesToEur: AuditRulesConfig["fxRatesToEur"]
): number {
  const rate = fxRatesToEur[currency] ?? 1;
  return roundCents(cents * rate);
}

export function formatMoneyFromCents(cents: number, currency: CurrencyCode = "EUR"): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents) / 100;
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${sign}${formatted} ${currency}`;
}

export function reconcilePayrollBatch(
  batch: PayrollBatch,
  rules: AuditRulesConfig
): BatchReconciliationSummary {
  const priorByEmp = new Map<string, PayrollLedgerRow>();
  for (const p of batch.priorRows) {
    priorByEmp.set(p.employeeId, p);
  }

  const eventsByEmp = new Map<string, HrLifecycleEvent[]>();
  for (const ev of batch.hrEvents) {
    const list = eventsByEmp.get(ev.employeeId) ?? [];
    list.push(ev);
    eventsByEmp.set(ev.employeeId, list);
  }

  const computedPeriodDays = countBusinessDaysInclusive(
    batch.periodStartDate,
    batch.periodEndDate,
    rules.publicHolidays
  );
  const periodBusinessDays =
    rules.periodBusinessDaysMode === "fixed" && rules.periodBusinessDays > 0
      ? rules.periodBusinessDays
      : Math.max(1, computedPeriodDays);

  const employeeIdCounts = new Map<string, number>();
  for (const row of batch.currentRows) {
    employeeIdCounts.set(row.employeeId, (employeeIdCounts.get(row.employeeId) ?? 0) + 1);
  }

  // Pre-group payable rows by normalized IBAN for Rule 2 collision detection
  const ibanGroups = new Map<string, PayrollLedgerRow[]>();
  for (const row of batch.currentRows) {
    if (row.grossCents <= 0 && row.netCents <= 0) continue;
    const ibanInfo = validateIban(row.iban);
    if (!ibanInfo.normalized) continue;
    const existing = ibanGroups.get(ibanInfo.normalized) ?? [];
    existing.push(row);
    ibanGroups.set(ibanInfo.normalized, existing);
  }

  const duplicateIbanGroups: DuplicateIbanGroup[] = [];
  const duplicateGroupByIban = new Map<string, DuplicateIbanGroup>();

  for (const [normalizedIban, rows] of ibanGroups.entries()) {
    const distinctIds = Array.from(new Set(rows.map((r) => r.employeeId)));
    if (distinctIds.length > 1) {
      const group: DuplicateIbanGroup = {
        normalizedIban,
        maskedIban: validateIban(normalizedIban).masked,
        employeeIds: distinctIds,
        employeeNames: rows.map((r) => r.fullName),
        totalNetCents: rows.reduce((sum, r) => sum + r.netCents, 0),
        currency: rows[0].currency,
      };
      duplicateIbanGroups.push(group);
      duplicateGroupByIban.set(normalizedIban, group);
    }
  }

  const results: ReconciledEmployeeResult[] = batch.currentRows.map((row) => {
    const prior = priorByEmp.get(row.employeeId) ?? null;
    const events = eventsByEmp.get(row.employeeId) ?? [];
    const iban = validateIban(row.iban);
    const findings: AnomalyFinding[] = [];

    const prevNetCents = prior?.netCents ?? 0;
    const prevGrossCents = prior?.grossCents ?? 0;
    const netDeltaCents = row.netCents - prevNetCents;
    const grossDeltaCents = row.grossCents - prevGrossCents;
    const netDeltaRatio = prior ? Math.abs(netDeltaCents) / Math.max(1, prevNetCents) : 1;

    const isPayable = row.grossCents > 0 || row.netCents > 0;
    const hasTerminatedBeforePeriod =
      Boolean(row.terminationDate && row.terminationDate < batch.periodStartDate) ||
      (row.status === "TERMINATED" &&
        (!row.terminationDate || row.terminationDate < batch.periodStartDate));

    // Rule 5: Terminated / ghost employee active in current close batch
    if (hasTerminatedBeforePeriod && isPayable) {
      findings.push({
        id: `${row.employeeId}-R5`,
        ruleCode: "BLOCKER_TERMINATED_IN_BATCH",
        severity: "BLOCKER",
        title: "Terminated employee active in payroll batch",
        detail: `${row.fullName} exited on ${row.terminationDate || "prior period"} (before ${batch.periodStartDate}) but carries ${formatMoneyFromCents(row.grossCents, row.currency)} gross payout.`,
        expectedCents: 0,
        actualCents: row.grossCents,
        deltaCents: row.grossCents,
      });
    }

    // Rule 6: Tax ID, Net > Gross, negative payout, or IBAN format/checksum failure
    const cleanTaxId = row.taxId.replace(/[^a-zA-Z0-9]/g, "");
    if (cleanTaxId.length < 5) {
      findings.push({
        id: `${row.employeeId}-R6-TAX`,
        ruleCode: "BLOCKER_INVALID_TAX_OR_NET",
        severity: "BLOCKER",
        title: "Missing or malformed fiscal tax ID",
        detail: `Tax identifier '${row.taxId || "EMPTY"}' fails minimum 5-character alphanumeric validation for tax filing.`,
        expectedCents: null,
        actualCents: null,
        deltaCents: null,
      });
    }
    if (row.netCents > row.grossCents || row.netCents < 0 || row.grossCents < 0) {
      findings.push({
        id: `${row.employeeId}-R6-NET`,
        ruleCode: "BLOCKER_INVALID_TAX_OR_NET",
        severity: "BLOCKER",
        title: "Invalid net/gross arithmetic relationship",
        detail: `Net (${formatMoneyFromCents(row.netCents, row.currency)}) cannot exceed gross (${formatMoneyFromCents(row.grossCents, row.currency)}) or be negative.`,
        expectedCents: row.grossCents,
        actualCents: row.netCents,
        deltaCents: row.netCents - row.grossCents,
      });
    }
    const componentSumCents =
      row.basePaidCents + row.bonusCents + row.overtimeCents + row.commissionCents;
    if (Math.abs(row.grossCents - componentSumCents) > rules.prorataToleranceCents) {
      findings.push({
        id: `${row.employeeId}-R6-GROSS`,
        ruleCode: "BLOCKER_INVALID_TAX_OR_NET",
        severity: "BLOCKER",
        title: "Gross pay does not match component sum",
        detail: `Gross (${formatMoneyFromCents(row.grossCents, row.currency)}) differs from base + bonus + overtime + commission (${formatMoneyFromCents(componentSumCents, row.currency)}).`,
        expectedCents: componentSumCents,
        actualCents: row.grossCents,
        deltaCents: row.grossCents - componentSumCents,
      });
    }
    if ((employeeIdCounts.get(row.employeeId) ?? 0) > 1) {
      findings.push({
        id: `${row.employeeId}-R6-DUPID`,
        ruleCode: "BLOCKER_INVALID_TAX_OR_NET",
        severity: "BLOCKER",
        title: "Duplicate employee ID in batch",
        detail: `Employee ID '${row.employeeId}' appears multiple times in the current close ledger.`,
        expectedCents: null,
        actualCents: null,
        deltaCents: null,
      });
    }
    if (isPayable && (!iban.isPresent || !iban.isFormatValid || !iban.isChecksumValid)) {
      findings.push({
        id: `${row.employeeId}-R6-IBAN`,
        ruleCode: "BLOCKER_INVALID_TAX_OR_NET",
        severity: "BLOCKER",
        title: "Invalid or missing bank IBAN",
        detail: iban.errorReason ?? "IBAN checksum failed ISO 13616 mod-97 verification.",
        expectedCents: null,
        actualCents: null,
        deltaCents: null,
      });
    }

    // Rule 2: Duplicate normalized IBAN across distinct employee IDs
    const dupGroup = iban.normalized ? duplicateGroupByIban.get(iban.normalized) : undefined;
    if (dupGroup && isPayable) {
      const peers = dupGroup.employeeIds.filter((id) => id !== row.employeeId);
      findings.push({
        id: `${row.employeeId}-R2`,
        ruleCode: "BLOCKER_DUPLICATE_IBAN",
        severity: "BLOCKER",
        title: "Duplicate IBAN collision across employees",
        detail: `IBAN ${iban.masked} is shared with ${peers.join(", ")}. Combined exposure: ${formatMoneyFromCents(dupGroup.totalNetCents, dupGroup.currency)}.`,
        expectedCents: row.netCents,
        actualCents: dupGroup.totalNetCents,
        deltaCents: dupGroup.totalNetCents - row.netCents,
        collidingEmployeeIds: peers,
      });
    }

    // Worked business days calculation for pro-rata and unpaid leave checks
    const joinedMidPeriod = Boolean(
      row.hireDate && row.hireDate > batch.periodStartDate && row.hireDate <= batch.periodEndDate
    );
    const exitedMidPeriod = Boolean(
      row.terminationDate &&
        row.terminationDate >= batch.periodStartDate &&
        row.terminationDate < batch.periodEndDate
    );

    let workedBusinessDays = periodBusinessDays;
    if (typeof row.workedBusinessDaysOverride === "number") {
      workedBusinessDays = row.workedBusinessDaysOverride;
    } else if (joinedMidPeriod || exitedMidPeriod) {
      const effectiveStart =
        row.hireDate && row.hireDate > batch.periodStartDate
          ? row.hireDate
          : batch.periodStartDate;
      const effectiveEnd =
        row.terminationDate && row.terminationDate < batch.periodEndDate
          ? row.terminationDate
          : batch.periodEndDate;
      workedBusinessDays = countBusinessDaysInclusive(
        effectiveStart,
        effectiveEnd,
        rules.publicHolidays
      );
    }

    const unpaidEvents = events.filter((e) => e.eventType === "UNPAID_LEAVE" && e.unpaidDays > 0);
    const totalUnpaidDays = unpaidEvents.reduce((sum, e) => sum + e.unpaidDays, 0);
    const expectedUnpaidDeductionCents =
      totalUnpaidDays > 0
        ? roundCents((row.contractBaseCents * totalUnpaidDays) / periodBusinessDays)
        : 0;

    let expectedBaseCents: number | null = null;

    // Rule 3: Pro-Rata Join/Exit formula drift (> tolerance)
    if (!hasTerminatedBeforePeriod && (joinedMidPeriod || exitedMidPeriod)) {
      const rawExpectedBase = roundCents(
        (row.contractBaseCents * workedBusinessDays) / periodBusinessDays
      );
      expectedBaseCents = Math.max(0, rawExpectedBase - expectedUnpaidDeductionCents);
      const prorataDrift = Math.abs(row.basePaidCents - expectedBaseCents);
      if (prorataDrift > rules.prorataToleranceCents) {
        findings.push({
          id: `${row.employeeId}-R3`,
          ruleCode: "BLOCKER_PRORATA_MISMATCH",
          severity: "BLOCKER",
          title: "Mid-month pro-rata calculation mismatch",
          detail: `Worked ${workedBusinessDays}/${periodBusinessDays} business days. Expected pro-rata base ${formatMoneyFromCents(expectedBaseCents, row.currency)}, paid ${formatMoneyFromCents(row.basePaidCents, row.currency)}.`,
          expectedCents: expectedBaseCents,
          actualCents: row.basePaidCents,
          deltaCents: row.basePaidCents - expectedBaseCents,
        });
      }
    }

    // Rule 4: Approved unpaid leave not deducted
    if (!hasTerminatedBeforePeriod && totalUnpaidDays > 0 && !joinedMidPeriod && !exitedMidPeriod) {
      const expectedAfterUnpaid = Math.max(0, row.contractBaseCents - expectedUnpaidDeductionCents);
      expectedBaseCents = expectedAfterUnpaid;
      if (row.basePaidCents > expectedAfterUnpaid + rules.prorataToleranceCents) {
        findings.push({
          id: `${row.employeeId}-R4`,
          ruleCode: "BLOCKER_MISSING_UNPAID_DEDUCTION",
          severity: "BLOCKER",
          title: "Approved unpaid leave not deducted",
          detail: `${totalUnpaidDays} approved unpaid leave day(s) require -${formatMoneyFromCents(expectedUnpaidDeductionCents, row.currency)} deduction (expected base ${formatMoneyFromCents(expectedAfterUnpaid, row.currency)}, paid ${formatMoneyFromCents(row.basePaidCents, row.currency)}).`,
          expectedCents: expectedAfterUnpaid,
          actualCents: row.basePaidCents,
          deltaCents: row.basePaidCents - expectedAfterUnpaid,
        });
      }
    }

    // Rule 1: Unexplained Month-over-Month Net/Gross Variance
    const explainingEvents = events.filter((e) =>
      [
        "PROMOTION",
        "BONUS",
        "JOINER",
        "EXIT",
        "UNPAID_LEAVE",
        "COMMISSION",
        "SALARY_ADJUSTMENT",
        "SEVERANCE",
      ].includes(e.eventType)
    );
    const totalExpectedEventDelta = explainingEvents.reduce(
      (sum, e) => sum + e.expectedDeltaCents,
      0
    );

    if (!hasTerminatedBeforePeriod) {
      if (!prior && isPayable) {
        const hasJoinerEvent = events.some((e) => e.eventType === "JOINER");
        if (!hasJoinerEvent) {
          findings.push({
            id: `${row.employeeId}-R1-NEW`,
            ruleCode: "BLOCKER_UNEXPLAINED_VARIANCE",
            severity: "BLOCKER",
            title: "Unrecognized payee missing prior ledger and JOINER event",
            detail: `${row.fullName} has no prior-month payroll record and no HR JOINER lifecycle event for ${formatMoneyFromCents(row.netCents, row.currency)} net pay.`,
            expectedCents: 0,
            actualCents: row.netCents,
            deltaCents: row.netCents,
          });
        }
      } else if (prior && prior.currency !== row.currency && explainingEvents.length === 0) {
        findings.push({
          id: `${row.employeeId}-R1-CCY`,
          ruleCode: "BLOCKER_UNEXPLAINED_VARIANCE",
          severity: "BLOCKER",
          title: "Unapproved currency change vs. prior ledger",
          detail: `Payroll currency changed from ${prior.currency} to ${row.currency} without a matching HR adjustment event.`,
          expectedCents: prevNetCents,
          actualCents: row.netCents,
          deltaCents: netDeltaCents,
        });
      } else if (prior && netDeltaRatio > rules.varianceThreshold) {
        const expectedBaseAdjustmentDelta =
          expectedBaseCents !== null ? expectedBaseCents - prior.basePaidCents : 0;
        const nonUnpaidEventDelta = explainingEvents
          .filter((e) => e.eventType !== "UNPAID_LEAVE")
          .reduce((sum, e) => sum + e.expectedDeltaCents, 0);
        const combinedBaseAndEventDelta =
          expectedBaseCents !== null
            ? expectedBaseAdjustmentDelta + nonUnpaidEventDelta
            : totalExpectedEventDelta;

        const hasReconcilingEvent =
          explainingEvents.length > 0 &&
          (Math.abs(grossDeltaCents - totalExpectedEventDelta) <=
            rules.reconciliationToleranceCents ||
            Math.abs(netDeltaCents - totalExpectedEventDelta) <=
              rules.reconciliationToleranceCents ||
            (expectedBaseCents !== null &&
              Math.abs(grossDeltaCents - combinedBaseAndEventDelta) <=
                rules.reconciliationToleranceCents));

        if (!hasReconcilingEvent) {
          const pct = (netDeltaRatio * 100).toFixed(1);
          findings.push({
            id: `${row.employeeId}-R1-VAR`,
            ruleCode: "BLOCKER_UNEXPLAINED_VARIANCE",
            severity: "BLOCKER",
            title: `Unexplained net variance (${netDeltaCents >= 0 ? "+" : "-"}${pct}%)`,
            detail: `Net changed from ${formatMoneyFromCents(prevNetCents, row.currency)} to ${formatMoneyFromCents(row.netCents, row.currency)} without a matching HR event reconciling the ${formatMoneyFromCents(grossDeltaCents, row.currency)} gross shift.`,
            expectedCents: prevNetCents + totalExpectedEventDelta,
            actualCents: row.netCents,
            deltaCents: netDeltaCents,
          });
        }
      }
    }

    // Rule 7: WARNING_OTE_CAP_OR_OVERTIME
    if (
      row.oteCommissionQuotaCents > 0 &&
      row.commissionCents > roundCents(row.oteCommissionQuotaCents * rules.oteCapMultiplier)
    ) {
      const capCents = roundCents(row.oteCommissionQuotaCents * rules.oteCapMultiplier);
      findings.push({
        id: `${row.employeeId}-R7-OTE`,
        ruleCode: "WARNING_OTE_CAP_OR_OVERTIME",
        severity: "WARNING",
        title: "Commission exceeds OTE quota cap",
        detail: `Commission ${formatMoneyFromCents(row.commissionCents, row.currency)} exceeds ${rules.oteCapMultiplier.toFixed(2)}x OTE cap (${formatMoneyFromCents(capCents, row.currency)}).`,
        expectedCents: capCents,
        actualCents: row.commissionCents,
        deltaCents: row.commissionCents - capCents,
      });
    }

    const hasOvertimeEvent = events.some((e) => e.eventType === "OVERTIME");
    if (
      row.contractBaseCents > 0 &&
      row.overtimeCents > roundCents(row.contractBaseCents * rules.overtimeSpikeMultiplier) &&
      !hasOvertimeEvent
    ) {
      const thresholdCents = roundCents(row.contractBaseCents * rules.overtimeSpikeMultiplier);
      findings.push({
        id: `${row.employeeId}-R7-OT`,
        ruleCode: "WARNING_OTE_CAP_OR_OVERTIME",
        severity: "WARNING",
        title: "Overtime spike above policy threshold",
        detail: `Overtime ${formatMoneyFromCents(row.overtimeCents, row.currency)} exceeds ${(rules.overtimeSpikeMultiplier * 100).toFixed(0)}% base limit (${formatMoneyFromCents(thresholdCents, row.currency)}) without OVERTIME event.`,
        expectedCents: thresholdCents,
        actualCents: row.overtimeCents,
        deltaCents: row.overtimeCents - thresholdCents,
      });
    }

    if (
      prior &&
      !hasTerminatedBeforePeriod &&
      netDeltaRatio > rules.warningVarianceThreshold &&
      netDeltaRatio <= rules.varianceThreshold &&
      explainingEvents.length === 0 &&
      !findings.some((f) => f.severity === "BLOCKER")
    ) {
      const pct = (netDeltaRatio * 100).toFixed(1);
      findings.push({
        id: `${row.employeeId}-R7-DRIFT`,
        ruleCode: "WARNING_OTE_CAP_OR_OVERTIME",
        severity: "WARNING",
        title: `Moderate unexplained variance (${netDeltaCents >= 0 ? "+" : "-"}${pct}%)`,
        detail: `Net variance is above the ${(rules.warningVarianceThreshold * 100).toFixed(0)}% review band but below the ${(rules.varianceThreshold * 100).toFixed(0)}% blocker gate.`,
        expectedCents: prevNetCents,
        actualCents: row.netCents,
        deltaCents: netDeltaCents,
      });
    }

    const hasBlocker = findings.some((f) => f.severity === "BLOCKER");
    const hasWarning = findings.some((f) => f.severity === "WARNING");
    const highestSeverity: "BLOCKER" | "WARNING" | "VERIFIED" = hasBlocker
      ? "BLOCKER"
      : hasWarning
        ? "WARNING"
        : "VERIFIED";

    const decision = batch.decisions[row.employeeId] ?? null;

    let releaseDisposition: "RELEASED" | "HELD" | "BLOCKED";
    if (decision?.status === "HOLD_FROM_BATCH") {
      releaseDisposition = "HELD";
    } else if (hasBlocker && decision?.status !== "APPROVED_EXCEPTION") {
      releaseDisposition = "BLOCKED";
    } else {
      releaseDisposition = "RELEASED";
    }

    return {
      employeeId: row.employeeId,
      fullName: row.fullName,
      department: row.department,
      costCenter: row.costCenter,
      currency: row.currency,
      current: row,
      prior,
      events,
      iban,
      netDeltaCents,
      netDeltaRatio,
      grossDeltaCents,
      expectedBaseCents,
      expectedUnpaidDeductionCents,
      workedBusinessDays,
      periodBusinessDays,
      findings,
      highestSeverity,
      decision,
      releaseDisposition,
      eurEquivalentNetCents: convertCentsToEur(row.netCents, row.currency, rules.fxRatesToEur),
      eurEquivalentGrossCents: convertCentsToEur(row.grossCents, row.currency, rules.fxRatesToEur),
    };
  });

  // Aggregate summary counts and EUR totals
  let activeBlockersCount = 0;
  let resolvedBlockersCount = 0;
  let openWarningsCount = 0;
  let heldCount = 0;
  let blockedCount = 0;
  let releasedCount = 0;
  let verifiedCount = 0;
  let warningCount = 0;

  let totalGrossEurCents = 0;
  let totalNetEurCents = 0;
  let releasedNetEurCents = 0;
  let heldNetEurCents = 0;
  let priorNetEurCents = 0;

  const currencyMap = new Map<CurrencyCode, CurrencyTotalBreakdown>();

  for (const row of results) {
    totalGrossEurCents += row.eurEquivalentGrossCents;
    totalNetEurCents += row.eurEquivalentNetCents;
    if (row.prior) {
      priorNetEurCents += convertCentsToEur(row.prior.netCents, row.prior.currency, rules.fxRatesToEur);
    }

    const currBucket = currencyMap.get(row.currency) ?? {
      currency: row.currency,
      grossCents: 0,
      netCents: 0,
      releasedNetCents: 0,
      heldNetCents: 0,
      rowCount: 0,
    };
    currBucket.grossCents += row.current.grossCents;
    currBucket.netCents += row.current.netCents;
    currBucket.rowCount += 1;

    if (row.releaseDisposition === "HELD") {
      heldCount += 1;
      heldNetEurCents += row.eurEquivalentNetCents;
      currBucket.heldNetCents += row.current.netCents;
    } else if (row.releaseDisposition === "BLOCKED") {
      blockedCount += 1;
    } else {
      releasedCount += 1;
      releasedNetEurCents += row.eurEquivalentNetCents;
      currBucket.releasedNetCents += row.current.netCents;
    }
    currencyMap.set(row.currency, currBucket);

    if (row.highestSeverity === "VERIFIED") {
      verifiedCount += 1;
    } else if (row.highestSeverity === "WARNING") {
      warningCount += 1;
    }

    const rowBlockerCount = row.findings.filter((f) => f.severity === "BLOCKER").length;
    const rowWarningCount = row.findings.filter((f) => f.severity === "WARNING").length;

    if (rowBlockerCount > 0) {
      if (
        row.decision?.status === "HOLD_FROM_BATCH" ||
        row.decision?.status === "APPROVED_EXCEPTION"
      ) {
        resolvedBlockersCount += rowBlockerCount;
      } else {
        activeBlockersCount += rowBlockerCount;
      }
    }
    if (rowWarningCount > 0 && !row.decision) {
      openWarningsCount += rowWarningCount;
    }
  }

  let gateStatus: GateStatus = "LOCKED";
  if (activeBlockersCount === 0 && releasedCount > 0) {
    gateStatus =
      batch.hrSignoff && batch.financeSignoff ? "SEALED" : "READY_FOR_DISBURSEMENT";
  }

  return {
    batchId: batch.id,
    batchName: batch.name,
    periodLabel: batch.periodLabel,
    periodStartDate: batch.periodStartDate,
    periodEndDate: batch.periodEndDate,
    totalEmployees: results.length,
    releasedCount,
    heldCount,
    blockedCount,
    verifiedCount,
    warningCount,
    activeBlockersCount,
    resolvedBlockersCount,
    openWarningsCount,
    duplicateIbanGroupCount: duplicateIbanGroups.length,
    totalGrossEurCents,
    totalNetEurCents,
    releasedNetEurCents,
    heldNetEurCents,
    priorNetEurCents,
    currencyTotals: Array.from(currencyMap.values()),
    gateStatus,
    rows: results,
    duplicateIbanGroups,
  };
}
