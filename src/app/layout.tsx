import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { AppShell } from "@/components/layout/AppShell";
import { PayrollGuardProvider } from "@/lib/storage/store";
import "./globals.css";

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-ibm-plex-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "PayrollGuard | Institutional Pre-Close Payroll Control Room",
  description:
    "Deterministic pre-close payroll variance auditor, IBAN collision detector, and SHA-256 Finance/HR disbursement gate.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${ibmPlexSans.variable} ${ibmPlexMono.variable}`}>
      <body className="min-h-screen bg-[#F8FAFC] text-[#0F172A] font-sans">
        <PayrollGuardProvider>
          <AppShell>{children}</AppShell>
        </PayrollGuardProvider>
      </body>
    </html>
  );
}
