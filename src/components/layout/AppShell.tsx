"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Eye,
  EyeOff,
  FileCheck2,
  Landmark,
  Menu,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Table2,
  X,
} from "lucide-react";
import { usePayrollGuard } from "@/lib/storage/store";
import { SettingsModal } from "./SettingsModal";
import { ToastViewport } from "../shared/ActionLoader";

const NAV_ITEMS = [
  { href: "/", label: "Command Center", icon: ShieldAlert },
  { href: "/audit", label: "Workbench", icon: Table2 },
  { href: "/rules", label: "Audit Rules", icon: SlidersHorizontal },
  { href: "/signoff", label: "Sign-Off & Export", icon: FileCheck2 },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { workspace, toggleMaskIbans, isSyncing } = usePayrollGuard();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-[#1D4ED8] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      <header className="no-print sticky top-0 z-40 border-b border-[#1E293B] bg-[#0F172A] text-white">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              href="/"
              className="no-wrap-control flex items-center gap-2 text-sm font-semibold tracking-tight text-white"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded bg-[#1D4ED8] text-white">
                <Landmark className="h-4 w-4" aria-hidden="true" />
              </span>
              <span>PayrollGuard</span>
            </Link>

            <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`no-wrap-control inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[#1D4ED8] text-white"
                        : "text-[#CBD5E1] hover:bg-[#1E293B] hover:text-white"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {isSyncing ? (
              <span className="hidden font-mono text-[11px] text-[#94A3B8] sm:inline">
                Syncing
              </span>
            ) : null}

            <button
              type="button"
              onClick={() => toggleMaskIbans()}
              className="no-wrap-control hidden items-center gap-1.5 rounded border border-[#334155] bg-[#1E293B] px-2.5 py-1.5 text-xs font-medium text-[#E2E8F0] hover:border-[#475569] hover:text-white sm:inline-flex"
              aria-pressed={workspace.maskIbans}
            >
              {workspace.maskIbans ? (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{workspace.maskIbans ? "IBAN Masked" : "IBAN Full"}</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="no-wrap-control inline-flex items-center gap-1.5 rounded border border-[#334155] bg-[#1E293B] px-2.5 py-1.5 text-xs font-medium text-[#E2E8F0] hover:border-[#475569] hover:text-white"
              aria-label="Open control room settings"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Settings</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="no-wrap-control inline-flex items-center justify-center rounded border border-[#334155] bg-[#1E293B] p-1.5 text-[#E2E8F0] md:hidden"
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen ? (
          <div className="border-t border-[#1E293B] bg-[#0F172A] px-4 py-2.5 md:hidden">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`no-wrap-control flex items-center gap-2 rounded px-3 py-2 text-xs font-medium ${
                      active
                        ? "bg-[#1D4ED8] text-white"
                        : "text-[#CBD5E1] hover:bg-[#1E293B]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
              <button
                type="button"
                onClick={() => toggleMaskIbans()}
                className="no-wrap-control mt-1 flex items-center gap-2 rounded border border-[#334155] bg-[#1E293B] px-3 py-2 text-xs font-medium text-[#E2E8F0]"
              >
                {workspace.maskIbans ? (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{workspace.maskIbans ? "IBAN Masked" : "IBAN Full"}</span>
              </button>
            </nav>
          </div>
        ) : null}
      </header>

      <main id="main-content" className="mx-auto w-full min-w-0 max-w-[1440px] flex-1 px-4 py-5 sm:px-6">
        {children}
      </main>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <ToastViewport />
    </div>
  );
}
