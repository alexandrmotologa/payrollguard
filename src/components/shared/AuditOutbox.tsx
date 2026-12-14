"use client";

import React, { useState } from "react";
import { Mail, MessageSquare, Send } from "lucide-react";
import { usePayrollGuard } from "@/lib/storage/store";
import { ActionLoader } from "./ActionLoader";

export function AuditOutboxPanel() {
  const { workspace, dispatchOutboxMessage } = usePayrollGuard();
  const [sendingId, setSendingId] = useState<string | null>(null);

  async function handleSend(id: string) {
    const msg = workspace.outbox.find((m) => m.id === id);
    if (!msg) return;
    setSendingId(id);
    await dispatchOutboxMessage(msg);
    setSendingId(null);
  }

  return (
    <section
      aria-labelledby="outbox-heading"
      className="rounded-md border border-[#E2E8F0] bg-white"
    >
      <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
        <h2 id="outbox-heading" className="text-sm font-semibold text-[#0F172A]">
          Audit Outbox & Notification Queue
        </h2>
        <span className="font-mono text-xs tabular-nums text-[#475569]">
          {workspace.outbox.length} items
        </span>
      </div>

      <div className="divide-y divide-[#E2E8F0]">
        {workspace.outbox.slice(0, 4).map((msg) => (
          <div key={msg.id} className="flex flex-col gap-2.5 p-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="no-wrap-control inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 font-mono text-[11px] font-medium text-[#0F172A]">
                  {msg.channel === "slack" ? (
                    <MessageSquare className="h-3 w-3 text-[#1D4ED8]" aria-hidden="true" />
                  ) : (
                    <Mail className="h-3 w-3 text-[#1D4ED8]" aria-hidden="true" />
                  )}
                  <span>{msg.recipient}</span>
                </span>
                <span
                  className={`no-wrap-control rounded px-2 py-0.5 text-[11px] font-semibold ${
                    msg.status === "dispatched"
                      ? "bg-[#ECFDF5] text-[#065F46]"
                      : msg.status === "failed"
                        ? "bg-[#FEF2F2] text-[#991B1B]"
                        : "bg-[#FFFBEB] text-[#92400E]"
                  }`}
                >
                  {msg.status === "dispatched"
                    ? "Dispatched"
                    : msg.status === "failed"
                      ? "Failed"
                      : "Queued"}
                </span>
              </div>
              <p className="mt-1.5 text-xs font-semibold text-[#0F172A]">{msg.subject}</p>
              <p className="mt-1 text-xs leading-relaxed text-[#475569]">{msg.body}</p>
            </div>

            <div className="shrink-0">
              {sendingId === msg.id ? (
                <ActionLoader label="Sending..." />
              ) : (
                <button
                  type="button"
                  onClick={() => handleSend(msg.id)}
                  className="no-wrap-control inline-flex items-center gap-1.5 rounded border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] active:scale-[0.98]"
                >
                  <Send className="h-3 w-3 text-[#1D4ED8]" aria-hidden="true" />
                  <span>
                    {msg.status === "dispatched" ? "Resend" : "Dispatch"}
                    <span className="sr-only"> {msg.recipient} ({msg.id})</span>
                  </span>
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
