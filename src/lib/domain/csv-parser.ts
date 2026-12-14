import type {
  CurrencyCode,
  EmploymentStatus,
  HrEventType,
  HrLifecycleEvent,
  PayrollLedgerRow,
  ReconciledEmployeeResult,
} from "../storage/types";

export const MAX_CSV_BYTES = 5 * 1024 * 1024;
export const MAX_CSV_ROWS = 2000;

export function parseCsvMatrix(rawText: string, maxRows = MAX_CSV_ROWS): string[][] {
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > MAX_CSV_BYTES) {
    throw new Error(`CSV file exceeds 5 MB limit (${(byteLength / (1024 * 1024)).toFixed(2)} MB).`);
  }

  const text = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell !== "")) {
        rows.push(row);
        if (rows.length > maxRows + 1) {
          throw new Error(`CSV exceeds maximum row limit of ${maxRows} data rows.`);
        }
      }
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    throw new Error("Malformed RFC-4180 CSV: unclosed quoted field.");
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== "")) {
    rows.push(row);
    if (rows.length > maxRows + 1) {
      throw new Error(`CSV exceeds maximum row limit of ${maxRows} data rows.`);
    }
  }

  return rows;
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function parseAmountToCents(raw: string | undefined, defaultValue = 0): number {
  if (!raw || raw.trim() === "") return defaultValue;
  let cleaned = raw.trim().replace(/[€$£\s]/g, "").replace(/\b(EUR|USD|GBP|RON)\b/gi, "");

  if (/^-?\d{1,3}(\.\d{3})+,\d{1,2}$/.test(cleaned)) {
    // European thousands dot + decimal comma, e.g. "4.500,50"
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d+,\d{1,2}$/.test(cleaned)) {
    // European decimal comma without thousands dot, e.g. "4500,50"
    cleaned = cleaned.replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    // European thousands dot without decimals, e.g. "4.500"
    cleaned = cleaned.replace(/\./g, "");
  } else {
    // Standard decimal dot with optional thousands commas, e.g. "4,500.50"
    cleaned = cleaned.replace(/,/g, "");
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid monetary value '${raw}'.`);
  }
  return Math.round(parsed * 100);
}

function normalizeCurrency(raw: string | undefined): CurrencyCode {
  const upper = (raw ?? "EUR").trim().toUpperCase();
  if (upper === "USD" || upper === "GBP" || upper === "RON" || upper === "EUR") {
    return upper;
  }
  return "EUR";
}

function normalizeEmploymentStatus(raw: string | undefined): EmploymentStatus {
  const upper = (raw ?? "ACTIVE").trim().toUpperCase().replace(/\s+/g, "_");
  if (
    upper === "ACTIVE" ||
    upper === "JOINER" ||
    upper === "EXIT" ||
    upper === "TERMINATED" ||
    upper === "ON_LEAVE"
  ) {
    return upper;
  }
  if (upper === "NEW_HIRE" || upper === "HIRED") return "JOINER";
  if (upper === "LEAVER" || upper === "RESIGNED") return "EXIT";
  return "ACTIVE";
}

function normalizeHrEventType(raw: string | undefined): HrEventType {
  const upper = (raw ?? "BONUS").trim().toUpperCase().replace(/[\s-]+/g, "_");
  switch (upper) {
    case "PROMOTION":
    case "BONUS":
    case "JOINER":
    case "EXIT":
    case "UNPAID_LEAVE":
    case "COMMISSION":
    case "OVERTIME":
    case "SALARY_ADJUSTMENT":
    case "SEVERANCE":
      return upper;
    case "NEW_HIRE":
      return "JOINER";
    case "TERMINATION":
    case "OFFBOARDING":
      return "EXIT";
    default:
      return "SALARY_ADJUSTMENT";
  }
}

function pickCell(
  row: string[],
  headerIndex: Map<string, number>,
  aliases: string[]
): string {
  for (const alias of aliases) {
    const idx = headerIndex.get(alias);
    if (idx !== undefined && idx < row.length) {
      return row[idx] ?? "";
    }
  }
  return "";
}

export function parsePayrollLedgerCsv(rawText: string): PayrollLedgerRow[] {
  const matrix = parseCsvMatrix(rawText);
  if (matrix.length < 2) {
    throw new Error("Payroll CSV must contain a header row and at least one employee row.");
  }

  const headers = matrix[0].map(normalizeHeader);
  const headerIndex = new Map<string, number>();
  headers.forEach((h, i) => {
    if (h && !headerIndex.has(h)) headerIndex.set(h, i);
  });

  if (!headerIndex.has("employeeid") && !headerIndex.has("empid") && !headerIndex.has("id")) {
    throw new Error("Payroll CSV is missing required 'employeeId' column.");
  }

  const rows: PayrollLedgerRow[] = [];
  const seenEmployeeIds = new Set<string>();
  for (let i = 1; i < matrix.length; i++) {
    const cells = matrix[i];
    const employeeId = pickCell(cells, headerIndex, ["employeeid", "empid", "id"]);
    const fullName = pickCell(cells, headerIndex, ["fullname", "name", "employeename"]);
    if (!employeeId || !fullName) {
      throw new Error(`Row ${i + 1}: 'employeeId' and 'fullName' are required.`);
    }
    if (seenEmployeeIds.has(employeeId)) {
      throw new Error(`Row ${i + 1}: duplicate employeeId '${employeeId}' in payroll CSV.`);
    }
    seenEmployeeIds.add(employeeId);

    const contractBaseCents = parseAmountToCents(
      pickCell(cells, headerIndex, ["contractbase", "contractsalary", "basesalary", "contractbaseeur"]),
      0
    );
    const basePaidCents = parseAmountToCents(
      pickCell(cells, headerIndex, ["basepaid", "paidbase", "basepay", "base"]),
      contractBaseCents
    );
    const bonusCents = parseAmountToCents(pickCell(cells, headerIndex, ["bonus", "bonuses"]), 0);
    const overtimeCents = parseAmountToCents(pickCell(cells, headerIndex, ["overtime", "otpay"]), 0);
    const commissionCents = parseAmountToCents(
      pickCell(cells, headerIndex, ["commission", "commissions"]),
      0
    );
    const oteCommissionQuotaCents = parseAmountToCents(
      pickCell(cells, headerIndex, ["otecommissionquota", "commissionquota", "otequota", "ote"]),
      0
    );
    const computedGross = basePaidCents + bonusCents + overtimeCents + commissionCents;
    const grossRaw = pickCell(cells, headerIndex, ["gross", "grosspay", "grosssalary"]);
    const grossCents = grossRaw ? parseAmountToCents(grossRaw) : computedGross;

    const netRaw = pickCell(cells, headerIndex, ["net", "netpay", "netsalary"]);
    if (!netRaw) {
      throw new Error(`Row ${i + 1} (${employeeId}): 'net' column value is required.`);
    }
    const netCents = parseAmountToCents(netRaw);

    const overrideRaw = pickCell(cells, headerIndex, ["workedbusinessdays", "workeddays"]);
    const workedBusinessDaysOverride =
      overrideRaw !== "" && Number.isFinite(Number(overrideRaw))
        ? Math.max(0, Math.min(31, Math.round(Number(overrideRaw))))
        : null;

    rows.push({
      employeeId,
      fullName,
      department: pickCell(cells, headerIndex, ["department", "dept"]) || "Operations",
      costCenter: pickCell(cells, headerIndex, ["costcenter", "cc"]) || "CC-100",
      currency: normalizeCurrency(pickCell(cells, headerIndex, ["currency", "ccy"])),
      contractBaseCents,
      basePaidCents,
      bonusCents,
      overtimeCents,
      commissionCents,
      oteCommissionQuotaCents,
      grossCents,
      netCents,
      iban: pickCell(cells, headerIndex, ["iban", "bankiban", "bankaccount"]),
      taxId: pickCell(cells, headerIndex, ["taxid", "fiscalid", "tin", "cnp"]),
      status: normalizeEmploymentStatus(pickCell(cells, headerIndex, ["status", "employmentstatus"])),
      hireDate: pickCell(cells, headerIndex, ["hiredate", "startdate"]),
      terminationDate: pickCell(cells, headerIndex, ["terminationdate", "exitdate", "enddate"]),
      workedBusinessDaysOverride,
    });
  }

  return rows;
}

export function parseHrEventsCsv(rawText: string): HrLifecycleEvent[] {
  const matrix = parseCsvMatrix(rawText);
  if (matrix.length === 0) return [];
  if (matrix.length === 1) return [];

  const headers = matrix[0].map(normalizeHeader);
  const headerIndex = new Map<string, number>();
  headers.forEach((h, i) => {
    if (h && !headerIndex.has(h)) headerIndex.set(h, i);
  });

  if (!headerIndex.has("employeeid") && !headerIndex.has("empid")) {
    throw new Error("HR Events CSV is missing required 'employeeId' column.");
  }

  const events: HrLifecycleEvent[] = [];
  for (let i = 1; i < matrix.length; i++) {
    const cells = matrix[i];
    const employeeId = pickCell(cells, headerIndex, ["employeeid", "empid"]);
    if (!employeeId) continue;

    const unpaidRaw = pickCell(cells, headerIndex, ["unpaiddays", "unpaidleavedays", "days"]);
    const unpaidDays =
      unpaidRaw !== "" && Number.isFinite(Number(unpaidRaw))
        ? Math.max(0, Math.min(31, Math.round(Number(unpaidRaw))))
        : 0;

    events.push({
      id: pickCell(cells, headerIndex, ["id", "eventid"]) || `EVT-${i}`,
      employeeId,
      eventType: normalizeHrEventType(pickCell(cells, headerIndex, ["eventtype", "type"])),
      effectiveDate: pickCell(cells, headerIndex, ["effectivedate", "date"]),
      expectedDeltaCents: parseAmountToCents(
        pickCell(cells, headerIndex, ["expecteddelta", "amount", "delta"]),
        0
      ),
      unpaidDays,
      approvedBy: pickCell(cells, headerIndex, ["approvedby", "approver"]) || "HR Operations",
      note: pickCell(cells, headerIndex, ["note", "notes", "reason", "description"]),
    });
  }

  return events;
}

export function neutralizeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  const needsFormulaNeutralization = /^[=+\-@\t\r]/.test(str);
  const safe = needsFormulaNeutralization ? `'${str}` : str;
  if (/[",\n\r]/.test(safe) || needsFormulaNeutralization) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatCentsPlain(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function serializePaymentReadyCsv(
  rows: ReconciledEmployeeResult[],
  batchId: string,
  manifestSha256: string
): string {
  const header = [
    "batchId",
    "employeeId",
    "fullName",
    "department",
    "costCenter",
    "currency",
    "iban",
    "taxId",
    "grossAmount",
    "netAmount",
    "disposition",
    "overrideReason",
    "manifestSha256",
  ].join(",");

  const payableRows = rows
    .filter((r) => r.releaseDisposition === "RELEASED" && r.current.netCents > 0)
    .sort((a, b) => a.employeeId.localeCompare(b.employeeId));

  const lines = payableRows.map((row) =>
    [
      batchId,
      row.employeeId,
      row.fullName,
      row.department,
      row.costCenter,
      row.currency,
      row.iban.normalized,
      row.current.taxId,
      formatCentsPlain(row.current.grossCents),
      formatCentsPlain(row.current.netCents),
      row.decision?.status === "APPROVED_EXCEPTION" ? "APPROVED_EXCEPTION" : "VERIFIED",
      row.decision?.reason ?? "",
      manifestSha256,
    ]
      .map(neutralizeCsvCell)
      .join(",")
  );

  return [header, ...lines].join("\n");
}

export function serializeLedgerRowsToCsv(rows: PayrollLedgerRow[]): string {
  const header = [
    "employeeId",
    "fullName",
    "department",
    "costCenter",
    "currency",
    "contractBase",
    "basePaid",
    "bonus",
    "overtime",
    "commission",
    "oteCommissionQuota",
    "gross",
    "net",
    "iban",
    "taxId",
    "status",
    "hireDate",
    "terminationDate",
  ].join(",");

  const lines = rows.map((row) =>
    [
      row.employeeId,
      row.fullName,
      row.department,
      row.costCenter,
      row.currency,
      formatCentsPlain(row.contractBaseCents),
      formatCentsPlain(row.basePaidCents),
      formatCentsPlain(row.bonusCents),
      formatCentsPlain(row.overtimeCents),
      formatCentsPlain(row.commissionCents),
      formatCentsPlain(row.oteCommissionQuotaCents),
      formatCentsPlain(row.grossCents),
      formatCentsPlain(row.netCents),
      row.iban,
      row.taxId,
      row.status,
      row.hireDate,
      row.terminationDate,
    ]
      .map(neutralizeCsvCell)
      .join(",")
  );

  return [header, ...lines].join("\n");
}

export function serializeHrEventsToCsv(events: HrLifecycleEvent[]): string {
  const header = [
    "id",
    "employeeId",
    "eventType",
    "effectiveDate",
    "expectedDelta",
    "unpaidDays",
    "approvedBy",
    "note",
  ].join(",");

  const lines = events.map((ev) =>
    [
      ev.id,
      ev.employeeId,
      ev.eventType,
      ev.effectiveDate,
      formatCentsPlain(ev.expectedDeltaCents),
      ev.unpaidDays,
      ev.approvedBy,
      ev.note,
    ]
      .map(neutralizeCsvCell)
      .join(",")
  );

  return [header, ...lines].join("\n");
}
