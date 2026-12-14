"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createSeedWorkspace } from "../data/seed";
import { generatePreCloseManifest } from "../domain/manifest";
import { reconcilePayrollBatch } from "../domain/reconciler";
import {
  applyAiBriefToBatch,
  applyOutboxMessageStatus,
  applyQueueOutboxMessage,
  applyResetWorkspace,
  applyRowDecision,
  applyRulesUpdate,
  applySetActiveBatch,
  applySignOff,
  applyToggleMaskIbans,
  applyUploadedBatch,
  getActiveBatch,
} from "./local-store";
import {
  AiBatchBrief,
  AuditRulesConfig,
  BatchReconciliationSummary,
  ExceptionDecisionStatus,
  HrLifecycleEvent,
  OutboxMessage,
  PayrollBatch,
  PayrollGuardWorkspace,
  PayrollGuardWorkspaceSchema,
  PayrollLedgerRow,
  ReviewerRole,
} from "./types";

const LOCAL_STORAGE_KEY = "payrollguard.workspace.v1";
const WORKSPACE_ID_KEY = "payrollguard.workspaceId.v1";
const SETTINGS_KEY = "payrollguard.clientSettings.v1";

export interface ClientAiSettings {
  aiProvider: "auto" | "gemini" | "openai" | "anthropic" | "deterministic";
  byokApiKey: string;
  webhookUrl: string;
}

export interface ToastNotice {
  id: string;
  tone: "success" | "warning" | "error" | "info";
  title: string;
  detail?: string;
}

interface PayrollGuardContextValue {
  workspace: PayrollGuardWorkspace;
  activeBatch: PayrollBatch;
  summary: BatchReconciliationSummary;
  liveSha256: string;
  storageMode: "loading" | "supabase" | "local" | "local-fallback";
  isHydrated: boolean;
  isSyncing: boolean;
  clientSettings: ClientAiSettings;
  toasts: ToastNotice[];
  dismissToast: (id: string) => void;
  notify: (tone: ToastNotice["tone"], title: string, detail?: string) => void;
  updateClientSettings: (next: ClientAiSettings) => void;
  setActiveBatch: (batchId: string) => void;
  toggleMaskIbans: (mask?: boolean) => void;
  decideRow: (input: {
    employeeId: string;
    status: ExceptionDecisionStatus;
    reviewerName: string;
    reviewerRole: ReviewerRole;
    reason: string;
  }) => void;
  updateRules: (rules: AuditRulesConfig) => void;
  signOffBatch: (input: {
    role: ReviewerRole;
    signerName: string;
    notes: string;
  }) => void;
  importBatch: (input: {
    name: string;
    periodLabel: string;
    periodStartDate: string;
    periodEndDate: string;
    currentRows: PayrollLedgerRow[];
    priorRows: PayrollLedgerRow[];
    hrEvents: HrLifecycleEvent[];
  }) => void;
  saveAiBrief: (brief: AiBatchBrief) => void;
  queueOutbox: (input: {
    channel: OutboxMessage["channel"];
    recipient: string;
    subject: string;
    body: string;
  }) => void;
  dispatchOutboxMessage: (message: OutboxMessage) => Promise<void>;
  resetWorkspace: () => void;
}

const PayrollGuardContext = createContext<PayrollGuardContextValue | null>(null);

function getOrCreateWorkspaceId(): string {
  if (typeof window === "undefined") return "default";
  const existing = window.localStorage.getItem(WORKSPACE_ID_KEY);
  if (existing && /^[a-zA-Z0-9_-]{3,32}$/.test(existing)) return existing;
  const fresh = `pg-${Math.random().toString(36).slice(2, 10)}`;
  window.localStorage.setItem(WORKSPACE_ID_KEY, fresh);
  return fresh;
}

export function PayrollGuardProvider({ children }: { children: React.ReactNode }) {
  const [workspace, setWorkspace] = useState<PayrollGuardWorkspace>(() => createSeedWorkspace());
  const [isHydrated, setIsHydrated] = useState(false);
  const [storageMode, setStorageMode] = useState<
    "loading" | "supabase" | "local" | "local-fallback"
  >("loading");
  const [isSyncing, setIsSyncing] = useState(false);
  const [liveSha256, setLiveSha256] = useState<string>("computing...");
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [clientSettings, setClientSettings] = useState<ClientAiSettings>({
    aiProvider: "auto",
    byokApiKey: "",
    webhookUrl: "",
  });

  const workspaceIdRef = useRef<string>("default");

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((tone: ToastNotice["tone"], title: string, detail?: string) => {
    const id = `toast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ id, tone, title, detail }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  useEffect(() => {
    workspaceIdRef.current = getOrCreateWorkspaceId();

    let cancelled = false;

    async function hydrate() {
      try {
        const savedSettings = window.sessionStorage.getItem(SETTINGS_KEY);
        if (savedSettings) {
          const parsed = JSON.parse(savedSettings) as Partial<ClientAiSettings>;
          if (!cancelled) {
            setClientSettings({
              aiProvider: parsed.aiProvider ?? "auto",
              byokApiKey: parsed.byokApiKey ?? "",
              webhookUrl: parsed.webhookUrl ?? "",
            });
          }
        }
      } catch {
        // ignore malformed session storage
      }
      let localFallback: PayrollGuardWorkspace | null = null;
      try {
        const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
        if (raw) {
          const parsed = PayrollGuardWorkspaceSchema.safeParse(JSON.parse(raw));
          if (parsed.success) localFallback = parsed.data;
        }
      } catch {
        // ignore corrupt localStorage
      }

      try {
        const res = await fetch(
          `/api/workspace?workspaceId=${encodeURIComponent(workspaceIdRef.current)}`,
          { cache: "no-store" }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          workspace: PayrollGuardWorkspace;
          storage: "supabase" | "local" | "local-fallback";
        };
        if (cancelled) return;

        if (data.storage === "supabase") {
          setWorkspace(data.workspace);
          window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data.workspace));
          setStorageMode("supabase");
        } else if (localFallback) {
          setWorkspace(localFallback);
          setStorageMode(data.storage);
        } else {
          setWorkspace(data.workspace);
          setStorageMode(data.storage);
        }
      } catch {
        if (cancelled) return;
        if (localFallback) setWorkspace(localFallback);
        setStorageMode("local");
      } finally {
        if (!cancelled) setIsHydrated(true);
      }
    }

    hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  const persistWorkspace = useCallback(
    (next: PayrollGuardWorkspace) => {
      try {
        window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }

      setIsSyncing(true);
      fetch("/api/workspace", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: workspaceIdRef.current,
          workspace: next,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as { storage?: "supabase" | "local" };
          if (data.storage === "supabase" || data.storage === "local") {
            setStorageMode(data.storage);
          }
        })
        .catch(() => {
          setStorageMode("local-fallback");
        })
        .finally(() => {
          setIsSyncing(false);
        });
    },
    []
  );

  const commitMutation = useCallback(
    (updater: (prev: PayrollGuardWorkspace) => PayrollGuardWorkspace) => {
      setWorkspace((prev) => {
        const next = updater(prev);
        persistWorkspace(next);
        return next;
      });
    },
    [persistWorkspace]
  );

  const activeBatch = useMemo(() => getActiveBatch(workspace), [workspace]);
  const summary = useMemo(
    () => reconcilePayrollBatch(activeBatch, workspace.rules),
    [activeBatch, workspace.rules]
  );

  useEffect(() => {
    let cancelled = false;
    generatePreCloseManifest(activeBatch, summary, workspace.rules)
      .then((m) => {
        if (!cancelled) setLiveSha256(m.sha256);
      })
      .catch(() => {
        if (!cancelled) setLiveSha256("sha256-unavailable");
      });
    return () => {
      cancelled = true;
    };
  }, [activeBatch, summary, workspace.rules]);

  const updateClientSettings = useCallback((next: ClientAiSettings) => {
    setClientSettings(next);
    try {
      window.sessionStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const setActiveBatch = useCallback(
    (batchId: string) => {
      commitMutation((prev) => applySetActiveBatch(prev, batchId));
    },
    [commitMutation]
  );

  const toggleMaskIbans = useCallback(
    (mask?: boolean) => {
      commitMutation((prev) =>
        applyToggleMaskIbans(prev, typeof mask === "boolean" ? mask : !prev.maskIbans)
      );
    },
    [commitMutation]
  );

  const decideRow = useCallback(
    (input: {
      employeeId: string;
      status: ExceptionDecisionStatus;
      reviewerName: string;
      reviewerRole: ReviewerRole;
      reason: string;
    }) => {
      try {
        commitMutation((prev) => applyRowDecision(prev, prev.activeBatchId, input));
        const label =
          input.status === "HOLD_FROM_BATCH"
            ? "Row held from payment batch"
            : input.status === "APPROVED_EXCEPTION"
              ? "Exception approved with audit reason"
              : "Row reopened for review";
        notify("success", label, `${input.employeeId} updated.`);
      } catch (err) {
        notify("error", "Decision rejected", err instanceof Error ? err.message : "Invalid decision.");
      }
    },
    [commitMutation, notify]
  );

  const updateRules = useCallback(
    (rules: AuditRulesConfig) => {
      try {
        commitMutation((prev) => applyRulesUpdate(prev, rules));
        notify("success", "Audit thresholds saved", "All batch checks recalculated deterministically.");
      } catch (err) {
        notify("error", "Invalid rules configuration", err instanceof Error ? err.message : "Check inputs.");
      }
    },
    [commitMutation, notify]
  );

  const signOffBatch = useCallback(
    (input: { role: ReviewerRole; signerName: string; notes: string }) => {
      try {
        commitMutation((prev) =>
          applySignOff(prev, prev.activeBatchId, {
            ...input,
            manifestSha256: liveSha256,
          })
        );
        notify(
          "success",
          input.role === "HR_OPS"
            ? "HR Ops verification recorded"
            : "Finance Controller release recorded"
        );
      } catch (err) {
        notify("error", "Sign-off blocked", err instanceof Error ? err.message : "Gate is locked.");
      }
    },
    [commitMutation, liveSha256, notify]
  );

  const importBatch = useCallback(
    (input: {
      name: string;
      periodLabel: string;
      periodStartDate: string;
      periodEndDate: string;
      currentRows: PayrollLedgerRow[];
      priorRows: PayrollLedgerRow[];
      hrEvents: HrLifecycleEvent[];
    }) => {
      commitMutation((prev) => applyUploadedBatch(prev, input));
      notify("success", "Payroll batch imported", `${input.currentRows.length} rows audited.`);
    },
    [commitMutation, notify]
  );

  const saveAiBrief = useCallback(
    (brief: AiBatchBrief) => {
      commitMutation((prev) => applyAiBriefToBatch(prev, prev.activeBatchId, brief));
    },
    [commitMutation]
  );

  const queueOutbox = useCallback(
    (input: {
      channel: OutboxMessage["channel"];
      recipient: string;
      subject: string;
      body: string;
    }) => {
      commitMutation((prev) => applyQueueOutboxMessage(prev, input));
      notify("info", "Notification queued", `Added to outbox for ${input.recipient}.`);
    },
    [commitMutation, notify]
  );

  const dispatchOutboxMessage = useCallback(
    async (message: OutboxMessage) => {
      try {
        const res = await fetch("/api/webhooks/dispatch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messageId: message.id,
            channel: message.channel,
            recipient: message.recipient,
            subject: message.subject,
            body: message.body,
            webhookUrl: clientSettings.webhookUrl || undefined,
          }),
        });
        const data = (await res.json()) as { error?: string; mode?: string };
        if (!res.ok) {
          commitMutation((prev) => applyOutboxMessageStatus(prev, message.id, "failed"));
          notify("error", "Outbox dispatch failed", data.error || `HTTP ${res.status}`);
          return;
        }
        commitMutation((prev) => applyOutboxMessageStatus(prev, message.id, "dispatched"));
        notify(
          "success",
          "Outbox notification dispatched",
          data.mode === "live-webhook"
            ? `Delivered to webhook for ${message.recipient}.`
            : `Recorded in audit outbox for ${message.recipient}.`
        );
      } catch (err) {
        commitMutation((prev) => applyOutboxMessageStatus(prev, message.id, "failed"));
        notify(
          "error",
          "Outbox dispatch error",
          err instanceof Error ? err.message : "Network error"
        );
      }
    },
    [clientSettings.webhookUrl, commitMutation, notify]
  );

  const resetWorkspace = useCallback(() => {
    commitMutation(() => applyResetWorkspace());
    notify("info", "Workspace reset", "Restored baseline September and August close batches.");
  }, [commitMutation, notify]);

  const value: PayrollGuardContextValue = {
    workspace,
    activeBatch,
    summary,
    liveSha256,
    storageMode,
    isHydrated,
    isSyncing,
    clientSettings,
    toasts,
    dismissToast,
    notify,
    updateClientSettings,
    setActiveBatch,
    toggleMaskIbans,
    decideRow,
    updateRules,
    signOffBatch,
    importBatch,
    saveAiBrief,
    queueOutbox,
    dispatchOutboxMessage,
    resetWorkspace,
  };

  return (
    <PayrollGuardContext.Provider value={value}>{children}</PayrollGuardContext.Provider>
  );
}

export function usePayrollGuard(): PayrollGuardContextValue {
  const ctx = useContext(PayrollGuardContext);
  if (!ctx) {
    throw new Error("usePayrollGuard must be used inside PayrollGuardProvider.");
  }
  return ctx;
}
