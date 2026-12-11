import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { parseTheme, THEME_COOKIE_NAME } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Klecx Backoffice", template: "%s · Klecx Backoffice" },
  description: "Internal admin console for Klecx.",
  robots: { index: false, follow: false, nocache: true },
  referrer: "same-origin",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Reading the request makes every page render per request, which the CSP
  // nonce needs (proxy.ts): Next.js adds it to its scripts while rendering.
  await headers();
  const cookieStore = await cookies();
  const theme = parseTheme(cookieStore.get(THEME_COOKIE_NAME)?.value);
  return (
    <html
      lang="en"
      data-theme={theme === "light" || theme === "dark" ? theme : undefined}
    >
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
