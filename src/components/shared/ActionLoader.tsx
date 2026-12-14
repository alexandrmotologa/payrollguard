"use client";

import React from "react";
import { AlertCircle, CheckCircle2, Info, Loader2, X } from "lucide-react";
import { usePayrollGuard } from "@/lib/storage/store";

export function ActionLoader({ label = "Processing..." }: { label?: string }) {
  return (
    <span className="no-wrap-control inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8]">
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function ToastViewport() {
  const { toasts, dismissToast } = usePayrollGuard();
  if (toasts.length === 0) return null;

  return (
    <div
      className="no-print fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const toneMap = {
          success: {
            border: "border-[#A7F3D0]",
            bg: "bg-[#FFFFFF]",
            icon: <CheckCircle2 className="h-4 w-4 text-[#047857] shrink-0" aria-hidden="true" />,
          },
          warning: {
            border: "border-[#FDE68A]",
            bg: "bg-[#FFFFFF]",
            icon: <AlertCircle className="h-4 w-4 text-[#B45309] shrink-0" aria-hidden="true" />,
          },
          error: {
            border: "border-[#FECACA]",
            bg: "bg-[#FFFFFF]",
            icon: <AlertCircle className="h-4 w-4 text-[#B91C1C] shrink-0" aria-hidden="true" />,
          },
          info: {
            border: "border-[#BFDBFE]",
            bg: "bg-[#FFFFFF]",
            icon: <Info className="h-4 w-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />,
          },
        }[toast.tone];

        return (
          <div
            key={toast.id}
            className={`flex items-start gap-2.5 rounded-md border ${toneMap.border} ${toneMap.bg} p-3 shadow-lg`}
          >
            <div className="mt-0.5">{toneMap.icon}</div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#0F172A]">{toast.title}</p>
              {toast.detail ? (
                <p className="mt-0.5 text-xs text-[#475569]">{toast.detail}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="rounded p-0.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
