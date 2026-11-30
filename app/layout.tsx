import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Klecx Backoffice", template: "%s · Klecx Backoffice" },
  description: "Internal admin console for Klecx.",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading the request makes every page render per request, which the CSP
  // nonce needs (proxy.ts): Next.js adds it to its scripts while rendering.
  await headers();
  return (
    <html lang="en">
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
