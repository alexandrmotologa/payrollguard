# Audit Rules Reference

All calculations run in integer cents (`1 EUR = 100 cents`) to prevent floating-point rounding discrepancies.

## Rule 1: Unexplained Variance (`BLOCKER_UNEXPLAINED_VARIANCE`)
- **Trigger:**
  1. Employee appears in Current Payroll with gross/net > 0, has no Prior Payroll record, and has no `JOINER` HR event.
  2. Employee currency changed from Prior Payroll without an HR adjustment event.
  3. Month-over-month net delta ratio `|currNet - prevNet| / max(1, prevNet)` exceeds `varianceThreshold` (default `0.15`), and no matching HR event (`PROMOTION`, `BONUS`, `JOINER`, `EXIT`, `UNPAID_LEAVE`, `COMMISSION`, `SALARY_ADJUSTMENT`) reconciles the change within `reconciliationToleranceCents` (default `100` cents).
- **Severity:** `BLOCKER`

## Rule 2: Duplicate Normalized IBAN (`BLOCKER_DUPLICATE_IBAN`)
- **Trigger:** Normalized IBAN (`raw.replace(/\s+/g, "").toUpperCase()`) appears on two or more distinct payable `employeeId` records (`currentGrossCents > 0 || currentNetCents > 0`).
- **Severity:** `BLOCKER`

## Rule 3: Pro-Rata Join/Exit Formula Drift (`BLOCKER_PRORATA_MISMATCH`)
- **Trigger:** Employee has a `hireDate` or `terminationDate` inside `[periodStartDate, periodEndDate]`. Expected base salary is `roundCents(contractBaseCents * (workedBusinessDays / periodBusinessDays))`. Fires when `|paidBaseCents - expectedBaseCents| > prorataToleranceCents` (default `50` cents).
- **Severity:** `BLOCKER`

## Rule 4: Approved Unpaid Leave Not Deducted (`BLOCKER_MISSING_UNPAID_DEDUCTION`)
- **Trigger:** Employee has an approved `UNPAID_LEAVE` HR event with `unpaidDays > 0`. Expected deduction is `roundCents(contractBaseCents * (unpaidDays / periodBusinessDays))`. Fires when `paidBaseCents` exceeds `expectedWorkedBaseCents - expectedDeductionCents + prorataToleranceCents`.
- **Severity:** `BLOCKER`

## Rule 5: Terminated Employee Active in Batch (`BLOCKER_TERMINATED_IN_BATCH`)
- **Trigger:** Employee has `terminationDate < periodStartDate` (or status `TERMINATED` prior to period start) and appears with `currentGrossCents > 0` or `currentNetCents > 0`.
- **Severity:** `BLOCKER`

## Rule 6: Missing Tax ID, Invalid IBAN, Gross Mismatch, Duplicate ID, or Net > Gross (`BLOCKER_INVALID_TAX_OR_NET`)
- **Trigger:**
  1. `taxId` is empty or shorter than 5 alphanumeric characters.
  2. `currentNetCents > currentGrossCents`, `currentNetCents < 0`, or `currentGrossCents < 0`.
  3. `currentGrossCents` differs from `basePaidCents + bonusCents + overtimeCents + commissionCents` by more than `prorataToleranceCents`.
  4. Duplicate `employeeId` appears in the same current close batch.
  5. Payable row has an empty IBAN or fails ISO 13616 IBAN format and mod-97 check-digit validation.
- **Severity:** `BLOCKER`

## Rule 7: Commission Cap or Overtime Spike (`WARNING_OTE_CAP_OR_OVERTIME`)
- **Trigger:**
  1. `currentCommissionCents > oteCapMultiplier * oteCommissionQuotaCents` (default `1.5x`).
  2. `currentOvertimeCents > overtimeSpikeMultiplier * contractBaseCents` (default `0.25x`) without an `OVERTIME` HR event.
  3. Moderate net variance between `warningVarianceThreshold` (default `0.08`) and `varianceThreshold` (`0.15`) without an explaining HR event.
- **Severity:** `WARNING`
