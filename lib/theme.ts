/**
 * Theme preference (light / dark / system) shared between the root layout
 * (server-side cookie read, zero flash, zero inline script under strict CSP)
 * and `<ThemeSwitcher>` on the client.
 */

export const THEME_COOKIE_NAME = "klecx-backoffice-theme";

export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export function parseTheme(value: string | null | undefined): Theme {
  if (value === "light" || value === "dark" || value === "system") return value;
  return "system";
}

export function applyThemeToDocument(theme: Theme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") {
    root.dataset.theme = theme;
  } else {
    delete root.dataset.theme;
  }
}

export function persistThemeCookie(theme: Theme): void {
  if (typeof document === "undefined") return;
  const secure =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? "; Secure"
      : "";
  document.cookie = `${THEME_COOKIE_NAME}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

export function readThemeCookie(): Theme {
  if (typeof document === "undefined") return "system";
  const match = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${THEME_COOKIE_NAME}=`));
  return parseTheme(match?.slice(THEME_COOKIE_NAME.length + 1));
}
