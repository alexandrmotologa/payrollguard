import { z } from "zod";

export const CurrencyCodeSchema = z.enum(["EUR", "USD", "GBP", "RON"]);
export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;

export const EmploymentStatusSchema = z.enum([
  "ACTIVE",
  "JOINER",
  "EXIT",
  "TERMINATED",
  "ON_LEAVE",
]);
export type EmploymentStatus = z.infer<typeof EmploymentStatusSchema>;

export const HrEventTypeSchema = z.enum([
  "PROMOTION",
  "BONUS",
  "JOINER",
  "EXIT",
  "UNPAID_LEAVE",
  "COMMISSION",
  "OVERTIME",
  "SALARY_ADJUSTMENT",
  "SEVERANCE",
]);
export type HrEventType = z.infer<typeof HrEventTypeSchema>;

export const RuleCodeSchema = z.enum([
  "BLOCKER_UNEXPLAINED_VARIANCE",
  "BLOCKER_DUPLICATE_IBAN",
  "BLOCKER_PRORATA_MISMATCH",
  "BLOCKER_MISSING_UNPAID_DEDUCTION",
  "BLOCKER_TERMINATED_IN_BATCH",
  "BLOCKER_INVALID_TAX_OR_NET",
  "WARNING_OTE_CAP_OR_OVERTIME",
]);
export type RuleCode = z.infer<typeof RuleCodeSchema>;

export const RuleSeveritySchema = z.enum(["BLOCKER", "WARNING"]);
export type RuleSeverity = z.infer<typeof RuleSeveritySchema>;

export const ExceptionDecisionStatusSchema = z.enum([
  "PENDING_REVIEW",
  "HOLD_FROM_BATCH",
  "APPROVED_EXCEPTION",
]);
export type ExceptionDecisionStatus = z.infer<typeof ExceptionDecisionStatusSchema>;

export const ReviewerRoleSchema = z.enum(["HR_OPS", "FINANCE_CONTROLLER"]);
export type ReviewerRole = z.infer<typeof ReviewerRoleSchema>;

export const PayrollLedgerRowSchema = z.object({
  employeeId: z.string().trim().min(1).max(64),
  fullName: z.string().trim().min(1).max(160),
  department: z.string().trim().min(1).max(80),
  costCenter: z.string().trim().max(40).default("CC-100"),
  currency: CurrencyCodeSchema.default("EUR"),
  contractBaseCents: z.number().int().min(0),
  basePaidCents: z.number().int(),
  bonusCents: z.number().int().default(0),
  overtimeCents: z.number().int().default(0),
  commissionCents: z.number().int().default(0),
  oteCommissionQuotaCents: z.number().int().min(0).default(0),
  grossCents: z.number().int(),
  netCents: z.number().int(),
  iban: z.string().trim().max(64).default(""),
  taxId: z.string().trim().max(64).default(""),
  status: EmploymentStatusSchema.default("ACTIVE"),
  hireDate: z.string().trim().max(20).default(""),
  terminationDate: z.string().trim().max(20).default(""),
  workedBusinessDaysOverride: z.number().int().min(0).max(31).nullable().optional(),
});
export type PayrollLedgerRow = z.infer<typeof PayrollLedgerRowSchema>;

export const HrLifecycleEventSchema = z.object({
  id: z.string().trim().min(1).max(80),
  employeeId: z.string().trim().min(1).max(64),
  eventType: HrEventTypeSchema,
  effectiveDate: z.string().trim().max(20).default(""),
  expectedDeltaCents: z.number().int().default(0),
  unpaidDays: z.number().int().min(0).max(31).default(0),
  approvedBy: z.string().trim().max(120).default("HR Operations"),
  note: z.string().trim().max(500).default(""),
});
export type HrLifecycleEvent = z.infer<typeof HrLifecycleEventSchema>;

export const AuditRulesConfigSchema = z.object({
  varianceThreshold: z.number().min(0.05).max(0.3).default(0.15),
  warningVarianceThreshold: z.number().min(0.02).max(0.2).default(0.08),
  reconciliationToleranceCents: z.number().int().min(0).max(10000).default(100),
  prorataToleranceCents: z.number().int().min(0).max(5000).default(50),
  oteCapMultiplier: z.number().min(1.0).max(5.0).default(1.5),
  overtimeSpikeMultiplier: z.number().min(0.05).max(1.0).default(0.25),
  periodBusinessDaysMode: z.enum(["auto", "fixed"]).default("auto"),
  periodBusinessDays: z.number().int().min(15).max(25).default(22),
  publicHolidays: z.array(z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/)).default([]),
  fxRatesToEur: z
    .object({
      EUR: z.number().positive(),
      USD: z.number().positive(),
      GBP: z.number().positive(),
      RON: z.number().positive(),
    })
    .default({
      EUR: 1.0,
      USD: 0.92,
      GBP: 1.18,
      RON: 0.201,
    }),
  defaultMaskIbans: z.boolean().default(true),
});
export type AuditRulesConfig = z.infer<typeof AuditRulesConfigSchema>;

export const ExceptionDecisionSchema = z.object({
  employeeId: z.string().trim().min(1).max(64),
  status: ExceptionDecisionStatusSchema,
  reviewerName: z.string().trim().max(120).default(""),
  reviewerRole: ReviewerRoleSchema.default("FINANCE_CONTROLLER"),
  reason: z.string().trim().max(600).default(""),
  decidedAt: z.string().trim().max(64),
});
export type ExceptionDecision = z.infer<typeof ExceptionDecisionSchema>;

export const SignOffRecordSchema = z.object({
  role: ReviewerRoleSchema,
  signerName: z.string().trim().min(2).max(120),
  signedAt: z.string().trim().min(4).max(64),
  notes: z.string().trim().max(500).default(""),
  manifestSha256: z.string().trim().min(16).max(128),
});
export type SignOffRecord = z.infer<typeof SignOffRecordSchema>;

export const AiEmployeeExplanationSchema = z.object({
  employeeId: z.string(),
  fullName: z.string(),
  rootCause: z.string(),
  recommendedAction: z.string(),
});

export const AiBatchBriefSchema = z.object({
  batchId: z.string(),
  generatedAt: z.string(),
  provider: z.enum(["gemini", "openai", "anthropic", "deterministic"]),
  model: z.string(),
  executiveSummary: z.string(),
  priorityActions: z.array(z.string()),
  employeeExplanations: z.array(AiEmployeeExplanationSchema),
  hrClarificationDraft: z.string(),
  slackDigest: z.string(),
});
export type AiBatchBrief = z.infer<typeof AiBatchBriefSchema>;

export const PayrollBatchSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(160),
  periodLabel: z.string().trim().min(1).max(80),
  periodStartDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEndDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  scenarioKind: z.enum(["anomaly", "clean", "custom"]).default("custom"),
  currentRows: z.array(PayrollLedgerRowSchema).max(2000),
  priorRows: z.array(PayrollLedgerRowSchema).max(2000),
  hrEvents: z.array(HrLifecycleEventSchema).max(2000),
  decisions: z.record(z.string(), ExceptionDecisionSchema).default({}),
  hrSignoff: SignOffRecordSchema.nullable().default(null),
  financeSignoff: SignOffRecordSchema.nullable().default(null),
  aiBrief: AiBatchBriefSchema.nullable().default(null),
  manifestSha256: z.string().nullable().default(null),
});
export type PayrollBatch = z.infer<typeof PayrollBatchSchema>;

export const AuditEventSchema = z.object({
  id: z.string(),
  timestamp: z.string(),
  actor: z.string(),
  action: z.string(),
  targetId: z.string().nullable().default(null),
  detail: z.string(),
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;

export const OutboxMessageSchema = z.object({
  id: z.string(),
  channel: z.enum(["slack", "email", "webhook"]),
  recipient: z.string(),
  subject: z.string(),
  body: z.string(),
  status: z.enum(["queued", "dispatched", "failed"]),
  createdAt: z.string(),
  dispatchedAt: z.string().nullable().default(null),
});
export type OutboxMessage = z.infer<typeof OutboxMessageSchema>;

export const PayrollGuardWorkspaceSchema = z.object({
  version: z.number().int().min(1).default(1),
  activeBatchId: z.string().min(1),
  rules: AuditRulesConfigSchema,
  maskIbans: z.boolean().default(true),
  batches: z.array(PayrollBatchSchema).min(1).max(12),
  auditLog: z.array(AuditEventSchema).max(200).default([]),
  outbox: z.array(OutboxMessageSchema).max(100).default([]),
});
export type PayrollGuardWorkspace = z.infer<typeof PayrollGuardWorkspaceSchema>;

export interface AnomalyFinding {
  id: string;
  ruleCode: RuleCode;
  severity: RuleSeverity;
  title: string;
  detail: string;
  expectedCents: number | null;
  actualCents: number | null;
  deltaCents: number | null;
  collidingEmployeeIds?: string[];
}

export interface IbanValidationResult {
  raw: string;
  normalized: string;
  masked: string;
  isPresent: boolean;
  isFormatValid: boolean;
  isChecksumValid: boolean;
  countryCode: string;
  errorReason: string | null;
}

export interface ReconciledEmployeeResult {
  employeeId: string;
  fullName: string;
  department: string;
  costCenter: string;
  currency: CurrencyCode;
  current: PayrollLedgerRow;
  prior: PayrollLedgerRow | null;
  events: HrLifecycleEvent[];
  iban: IbanValidationResult;
  netDeltaCents: number;
  netDeltaRatio: number;
  grossDeltaCents: number;
  expectedBaseCents: number | null;
  expectedUnpaidDeductionCents: number;
  workedBusinessDays: number;
  periodBusinessDays: number;
  findings: AnomalyFinding[];
  highestSeverity: "BLOCKER" | "WARNING" | "VERIFIED";
  decision: ExceptionDecision | null;
  releaseDisposition: "RELEASED" | "HELD" | "BLOCKED";
  eurEquivalentNetCents: number;
  eurEquivalentGrossCents: number;
}

export interface DuplicateIbanGroup {
  normalizedIban: string;
  maskedIban: string;
  employeeIds: string[];
  employeeNames: string[];
  totalNetCents: number;
  currency: CurrencyCode;
}

export interface CurrencyTotalBreakdown {
  currency: CurrencyCode;
  grossCents: number;
  netCents: number;
  releasedNetCents: number;
  heldNetCents: number;
  rowCount: number;
}

export type GateStatus = "LOCKED" | "READY_FOR_DISBURSEMENT" | "SEALED";

export interface BatchReconciliationSummary {
  batchId: string;
  batchName: string;
  periodLabel: string;
  periodStartDate: string;
  periodEndDate: string;
  totalEmployees: number;
  releasedCount: number;
  heldCount: number;
  blockedCount: number;
  verifiedCount: number;
  warningCount: number;
  activeBlockersCount: number;
  resolvedBlockersCount: number;
  openWarningsCount: number;
  duplicateIbanGroupCount: number;
  totalGrossEurCents: number;
  totalNetEurCents: number;
  releasedNetEurCents: number;
  heldNetEurCents: number;
  priorNetEurCents: number;
  currencyTotals: CurrencyTotalBreakdown[];
  gateStatus: GateStatus;
  rows: ReconciledEmployeeResult[];
  duplicateIbanGroups: DuplicateIbanGroup[];
}
