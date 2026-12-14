"use client";

import React, { useEffect, useState } from "react";
import { RotateCcw, Shield, X } from "lucide-react";
import { usePayrollGuard } from "@/lib/storage/store";

function SettingsDialogContent({ onClose }: { onClose: () => void }) {
  const {
    clientSettings,
    updateClientSettings,
    workspace,
    toggleMaskIbans,
    resetWorkspace,
    storageMode,
    notify,
  } = usePayrollGuard();

  const [aiProvider, setAiProvider] = useState(clientSettings.aiProvider);
  const [byokApiKey, setByokApiKey] = useState(clientSettings.byokApiKey);
  const [webhookUrl, setWebhookUrl] = useState(clientSettings.webhookUrl);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    updateClientSettings({
      aiProvider,
      byokApiKey: byokApiKey.trim(),
      webhookUrl: webhookUrl.trim(),
    });
    notify("success", "Control room settings saved", "Session preferences updated.");
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="w-full max-w-lg rounded-md border border-[#CBD5E1] bg-white shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
            <h2 id="settings-modal-title" className="text-sm font-semibold text-[#0F172A]">
              Control Room & AI Configuration
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            aria-label="Close settings modal"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 p-5">
          <div className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#334155]">
            Persistence mode:{" "}
            <span className="font-mono font-semibold text-[#0F172A]">{storageMode}</span>
          </div>

          <div>
            <label
              htmlFor="settings-ai-provider"
              className="block text-xs font-semibold text-[#0F172A]"
            >
              Batch Explainer Provider
            </label>
            <select
              id="settings-ai-provider"
              value={aiProvider}
              onChange={(e) =>
                setAiProvider(e.target.value as typeof aiProvider)
              }
              className="mt-1.5 w-full rounded border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
            >
              <option value="auto">Auto (Server Key or Deterministic Fallback)</option>
              <option value="deterministic">Deterministic Finance Engine Only</option>
              <option value="gemini">Google Gemini (Server or BYOK)</option>
              <option value="openai">OpenAI (Server or BYOK)</option>
              <option value="anthropic">Anthropic (Server or BYOK)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="settings-byok-key"
              className="block text-xs font-semibold text-[#0F172A]"
            >
              Ephemeral BYOK API Key (Session Only)
            </label>
            <input
              id="settings-byok-key"
              type="password"
              value={byokApiKey}
              onChange={(e) => setByokApiKey(e.target.value)}
              placeholder="Optional AIza... or sk-... key"
              autoComplete="off"
              className="mt-1.5 w-full rounded border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-xs text-[#0F172A] placeholder:text-[#64748B]"
            />
            <p className="mt-1 text-xs text-[#475569]">
              Kept in browser session storage only and never persisted to Postgres.
            </p>
          </div>

          <div>
            <label
              htmlFor="settings-webhook-url"
              className="block text-xs font-semibold text-[#0F172A]"
            >
              Outbound #finance-payroll Webhook (HTTPS Only)
            </label>
            <input
              id="settings-webhook-url"
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://hooks.slack.com/services/..."
              className="mt-1.5 w-full rounded border border-[#CBD5E1] bg-white px-3 py-2 font-mono text-xs text-[#0F172A] placeholder:text-[#64748B]"
            />
            <p className="mt-1 text-xs text-[#475569]">
              Protected by anti-SSRF filtering. Private IPs and HTTP URLs are rejected.
            </p>
          </div>

          <div className="flex items-center justify-between rounded border border-[#E2E8F0] px-3 py-2.5">
            <div>
              <p className="text-xs font-semibold text-[#0F172A]">Mask IBAN Values in UI</p>
              <p className="text-xs text-[#475569]">
                Shows MD24 **** **** 4419 while keeping SHA-256 checks full.
              </p>
            </div>
            <button
              type="button"
              onClick={() => toggleMaskIbans()}
              className={`no-wrap-control rounded border px-3 py-1.5 text-xs font-semibold transition-colors ${
                workspace.maskIbans
                  ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1E40AF]"
                  : "border-[#CBD5E1] bg-white text-[#334155]"
              }`}
            >
              {workspace.maskIbans ? "Masked" : "Full IBAN"}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-4">
            <button
              type="button"
              onClick={() => {
                resetWorkspace();
                onClose();
              }}
              className="no-wrap-control inline-flex items-center gap-1.5 rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Sandbox Data</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="no-wrap-control rounded border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="no-wrap-control rounded bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
              >
                Save Preferences
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SettingsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;
  return <SettingsDialogContent onClose={onClose} />;
}
