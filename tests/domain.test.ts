import { describe, expect, it } from "vitest";
import { createSeedWorkspace, DEFAULT_AUDIT_RULES } from "@/lib/data/seed";
import {
  neutralizeCsvCell,
  parseAmountToCents,
  parseHrEventsCsv,
  parsePayrollLedgerCsv,
  serializePaymentReadyCsv,
} from "@/lib/domain/csv-parser";
import { maskIban, normalizeIban, validateIban } from "@/lib/domain/iban";
import { generatePreCloseManifest } from "@/lib/domain/manifest";
import { countBusinessDaysInclusive, reconcilePayrollBatch } from "@/lib/domain/reconciler";

describe("IBAN normalization, masking, and ISO 13616 mod-97 validation", () => {
  it("normalizes whitespace and validates valid mod-97 IBANs", () => {
    const res = validateIban("de62 3704 0044 0532 0130 01");
    expect(res.normalized).toBe("DE62370400440532013001");
    expect(res.isFormatValid).toBe(true);
    expect(res.isChecksumValid).toBe(true);
    expect(maskIban(res.normalized)).toContain("DE62");
    expect(maskIban(res.normalized)).toContain("3001");
    expect(maskIban(res.normalized)).toContain("****");
  });

  it("rejects corrupted IBAN check digits and wrong country lengths", () => {
    const badChecksum = validateIban("ES9921000418450200051301");
    expect(badChecksum.isFormatValid).toBe(true);
    expect(badChecksum.isChecksumValid).toBe(false);

    const badLength = validateIban("DE6237040044");
    expect(badLength.isFormatValid).toBe(false);
    expect(badLength.isChecksumValid).toBe(false);
  });
});

describe("Deterministic 7-rule payroll reconciliation engine", () => {
  it("counts business days accurately excluding weekends and public holidays", () => {
    expect(countBusinessDaysInclusive("2026-09-01", "2026-09-30")).toBe(22);
    expect(countBusinessDaysInclusive("2026-09-14", "2026-09-30")).toBe(13);
    expect(countBusinessDaysInclusive("2026-09-10", "2026-09-30")).toBe(15);
    expect(
      countBusinessDaysInclusive("2026-09-01", "2026-09-30", ["2026-09-15"])
    ).toBe(21);
  });

  it("triggers all 7 rules accurately on the September Anomaly Batch", () => {
    const ws = createSeedWorkspace();
    const sept = ws.batches[0];
    const summary = reconcilePayrollBatch(sept, ws.rules);

    expect(summary.gateStatus).toBe("LOCKED");
    expect(summary.duplicateIbanGroupCount).toBe(1);
    expect(summary.duplicateIbanGroups[0].employeeIds).toEqual(["EMP-1003", "EMP-1012"]);

    const byId = new Map(summary.rows.map((r) => [r.employeeId, r]));

    expect(byId.get("EMP-1002")?.findings.map((f) => f.ruleCode)).toContain(
      "BLOCKER_UNEXPLAINED_VARIANCE"
    );
    expect(byId.get("EMP-1003")?.findings.map((f) => f.ruleCode)).toContain(
      "BLOCKER_DUPLICATE_IBAN"
    );
    expect(byId.get("EMP-1012")?.findings.map((f) => f.ruleCode)).toContain(
      "BLOCKER_DUPLICATE_IBAN"
    );
    expect(byId.get("EMP-1004")?.findings.map((f) => f.ruleCode)).toContain(
      "BLOCKER_MISSING_UNPAID_DEDUCTION"
    );
    expect(byId.get("EMP-1005")?.findings.map((f) => f.ruleCode)).toContain(
      "BLOCKER_PRORATA_MISMATCH"
    );
    expect(byId.get("EMP-1005")?.expectedBaseCents).toBe(390000);

    expect(byId.get("EMP-1006")?.findings.map((f) => f.ruleCode)).toContain(
      "BLOCKER_TERMINATED_IN_BATCH"
    );
    expect(byId.get("EMP-1007")?.findings.map((f) => f.ruleCode)).toContain(
      "BLOCKER_INVALID_TAX_OR_NET"
    );
    expect(byId.get("EMP-1008")?.findings.map((f) => f.ruleCode)).toEqual([
      "WARNING_OTE_CAP_OR_OVERTIME",
    ]);
    expect(byId.get("EMP-1011")?.highestSeverity).toBe("WARNING");
    expect(byId.get("EMP-1011")?.findings.map((f) => f.ruleCode)).toContain(
      "WARNING_OTE_CAP_OR_OVERTIME"
    );

    // Clean mid-month joiner and clean promotion pass with zero findings
    expect(byId.get("EMP-1009")?.highestSeverity).toBe("VERIFIED");
    expect(byId.get("EMP-1009")?.expectedBaseCents).toBe(375000);
    expect(byId.get("EMP-1010")?.highestSeverity).toBe("VERIFIED");
  });

  it("unlocks the gate when every blocker is held or explicitly approved, and seals with SHA-256", async () => {
    const ws = createSeedWorkspace();
    const sept = structuredClone(ws.batches[0]);

    const blockerIds = ["EMP-1002", "EMP-1003", "EMP-1004", "EMP-1005", "EMP-1006", "EMP-1007", "EMP-1012"];
    for (const empId of blockerIds) {
      if (empId === "EMP-1003") {
        sept.decisions[empId] = {
          employeeId: empId,
          status: "APPROVED_EXCEPTION",
          reviewerName: "Noah Van Dijk",
          reviewerRole: "FINANCE_CONTROLLER",
          reason: "Verified primary bank mandate for Claire Moreau; EMP-1012 held.",
          decidedAt: "2026-09-28T10:00:00.000Z",
        };
      } else {
        sept.decisions[empId] = {
          employeeId: empId,
          status: "HOLD_FROM_BATCH",
          reviewerName: "Ana Moldovan",
          reviewerRole: "HR_OPS",
          reason: "Held pending payroll correction before off-cycle run.",
          decidedAt: "2026-09-28T10:00:00.000Z",
        };
      }
    }

    const summary = reconcilePayrollBatch(sept, ws.rules);
    expect(summary.activeBlockersCount).toBe(0);
    expect(summary.gateStatus).toBe("READY_FOR_DISBURSEMENT");
    expect(summary.heldCount).toBe(6);
    expect(summary.releasedCount).toBe(10);

    const manifest1 = await generatePreCloseManifest(sept, summary, DEFAULT_AUDIT_RULES);
    const manifest2 = await generatePreCloseManifest(sept, summary, DEFAULT_AUDIT_RULES);
    expect(manifest1.sha256).toHaveLength(64);
    expect(manifest1.sha256).toBe(manifest2.sha256);

    // Filtered payment CSV excludes held rows and includes released rows
    const csv = serializePaymentReadyCsv(summary.rows, sept.id, manifest1.sha256);
    expect(csv).toContain("EMP-1003");
    expect(csv).not.toContain("EMP-1006");
    expect(csv).not.toContain("EMP-1002");
  });

  it("recognizes August Clean Close as SEALED with zero blockers and matching SHA-256", async () => {
    const ws = createSeedWorkspace();
    const aug = ws.batches[1];
    const summary = reconcilePayrollBatch(aug, ws.rules);
    const manifest = await generatePreCloseManifest(aug, summary, ws.rules);
    expect(summary.activeBlockersCount).toBe(0);
    expect(summary.gateStatus).toBe("SEALED");
    expect(aug.hrSignoff?.manifestSha256).toBe(manifest.sha256);
    expect(aug.financeSignoff?.manifestSha256).toBe(manifest.sha256);
  });
});

describe("RFC-4180 CSV parser and formula-injection neutralization", () => {
  it("parses quoted amounts, BOM, and HR events accurately", () => {
    const payrollCsv =
      "\uFEFFemployeeId,fullName,department,currency,contractBase,basePaid,bonus,gross,net,iban,taxId,status\n" +
      'E-1,"Popescu, Elena",Engineering,EUR,"5,200.00",5200.00,0,5200.00,3432.00,DE62 3704 0044 0532 0130 01,DE-12345,ACTIVE\n';

    const rows = parsePayrollLedgerCsv(payrollCsv);
    expect(rows).toHaveLength(1);
    expect(rows[0].fullName).toBe("Popescu, Elena");
    expect(rows[0].contractBaseCents).toBe(520000);
    expect(rows[0].netCents).toBe(343200);
    expect(normalizeIban(rows[0].iban)).toBe("DE62370400440532013001");

    const hrCsv =
      "id,employeeId,eventType,effectiveDate,expectedDelta,unpaidDays,approvedBy,note\n" +
      "EV-1,E-1,BONUS,2026-09-20,500.00,0,VP Eng,Spot bonus\n";
    const events = parseHrEventsCsv(hrCsv);
    expect(events).toHaveLength(1);
    expect(events[0].expectedDeltaCents).toBe(50000);
  });

  it("neutralizes dangerous formula prefixes on CSV export", () => {
    expect(neutralizeCsvCell("=CMD|'/C calc'!A0")).toBe(`"'=CMD|'/C calc'!A0"`);
    expect(neutralizeCsvCell("+1+1")).toBe(`"'+1+1"`);
    expect(neutralizeCsvCell("@SUM(A1:A2)")).toBe(`"'@SUM(A1:A2)"`);
    expect(neutralizeCsvCell("Normal Name")).toBe("Normal Name");
  });

  it("parses European thousands-dot and decimal-comma numbers accurately and rejects duplicate employeeId", () => {
    expect(parseAmountToCents("4.500,50")).toBe(450050);
    expect(parseAmountToCents("4.500")).toBe(450000);
    expect(parseAmountToCents("4500,50")).toBe(450050);
    expect(parseAmountToCents("4,500.50")).toBe(450050);

    const dupCsv =
      "employeeId,fullName,department,currency,contractBase,basePaid,gross,net,iban,taxId\n" +
      "E-1,Alice,Eng,EUR,5000,5000,5000,3300,DE62370400440532013001,DE-12345\n" +
      "E-1,Alice Dup,Eng,EUR,5000,5000,5000,3300,DE62370400440532013001,DE-12345\n";
    expect(() => parsePayrollLedgerCsv(dupCsv)).toThrow(/duplicate employeeId/i);
  });
});

describe("Audit hardening: Rule 1 no-bypass, Rule 6 gross sum, and public holiday auto-denominator", () => {
  it("flags unexplained bonus even when employee also has UNPAID_LEAVE, and flags gross component mismatch", () => {
    const ws = createSeedWorkspace();
    const sept = structuredClone(ws.batches[0]);
    // Give EMP-1004 (who has UNPAID_LEAVE) a huge unexplained bonus AND corrupt gross sum
    const emp1004 = sept.currentRows.find((r) => r.employeeId === "EMP-1004")!;
    emp1004.bonusCents = 800000;
    emp1004.grossCents = 2200000; // component sum is 1,100,000 + 800,000 = 1,900,000
    emp1004.netCents = 1300000;

    const summary = reconcilePayrollBatch(sept, ws.rules);
    const res1004 = summary.rows.find((r) => r.employeeId === "EMP-1004")!;
    const codes = res1004.findings.map((f) => f.ruleCode);
    expect(codes).toContain("BLOCKER_MISSING_UNPAID_DEDUCTION");
    expect(codes).toContain("BLOCKER_UNEXPLAINED_VARIANCE");
    expect(codes).toContain("BLOCKER_INVALID_TAX_OR_NET");
  });

  it("updates both numerator and denominator in auto mode when publicHolidays are added", () => {
    const ws = createSeedWorkspace();
    const rulesWithHoliday = {
      ...ws.rules,
      periodBusinessDaysMode: "auto" as const,
      publicHolidays: ["2026-09-15"],
    };
    const summary = reconcilePayrollBatch(ws.batches[0], rulesWithHoliday);
    const joiner = summary.rows.find((r) => r.employeeId === "EMP-1009")!;
    expect(joiner.periodBusinessDays).toBe(21);
    expect(joiner.workedBusinessDays).toBe(14);
  });
});
