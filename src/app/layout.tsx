import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: {
    default: "Vessel Portal — Fleet Management",
    template: "%s · Vessel Portal",
  },
  description:
    "Executive vessel management portal for domestic RORO and passenger ferry operations: compliance vault, maintenance, audits, OPEX and fleet status.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-background text-foreground">
        {children}
        <Toaster theme="light" position="top-right" richColors closeButton />
      </body>
    </html>
  );
}
