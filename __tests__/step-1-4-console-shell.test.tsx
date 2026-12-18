/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { BUILT_IN_ROLES } from "@/lib/permissions/catalog";
import { navFor } from "@/lib/permissions/nav";
import { THEME_COOKIE_NAME } from "@/lib/theme";
import { ConsoleShell } from "@/components/layout/console-shell";
import { ThemeSwitcher } from "@/components/layout/theme-switcher";

let mockPathname = "/";

jest.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

beforeEach(() => {
  mockPathname = "/";
  delete document.documentElement.dataset.theme;
  document.cookie = `${THEME_COOKIE_NAME}=; Path=/; Max-Age=0`;
});

describe("<ConsoleShell>", () => {
  it.each(BUILT_IN_ROLES)(
    "renders only permitted sections for built-in role: $name",
    (role) => {
      const nav = navFor(role.permissions);
      render(
        <ConsoleShell
          env="preview"
          initialTheme="system"
          admin={{
            name: `${role.name} Staff`,
            email: `${role.key}@example.com`,
            roles: [role.name],
          }}
          nav={nav}
          canSearchPeople={role.permissions.includes("users.read")}
          signOutAction={async () => {}}
        >
          <div>Body content</div>
        </ConsoleShell>
      );

      // Environment badge always shown.
      expect(screen.getByText("PREVIEW")).toBeInTheDocument();

      // Person search (Step 4.1) only with users.read: a GET form to /people.
      if (role.permissions.includes("users.read")) {
        const search = screen.getByRole("searchbox");
        expect(search).toBeEnabled();
        expect(search).toHaveAttribute("name", "q");
        expect(search.closest("form")).toHaveAttribute("action", "/people");
      } else {
        expect(screen.queryByRole("searchbox")).toBeNull();
      }

      // Sidebar shows only permitted items and hides empty sections.
      const sidebar = screen.getByLabelText("Sidebar");
      expect(
        within(sidebar).getByRole("link", { name: "Overview" })
      ).toHaveAttribute("aria-current", "page");
      expect(
        within(sidebar).getByRole("link", { name: "Approvals" })
      ).toBeInTheDocument();

      if (role.key === "owner" || role.key === "admin") {
        expect(
          within(sidebar).getByRole("link", { name: "Admins" })
        ).toBeInTheDocument();
        expect(
          within(sidebar).getByRole("link", { name: "Roles" })
        ).toBeInTheDocument();
        expect(
          within(sidebar).getByRole("link", { name: "Audit log" })
        ).toBeInTheDocument();
      } else {
        expect(
          within(sidebar).queryByRole("link", { name: "Admins" })
        ).toBeNull();
        expect(
          within(sidebar).queryByRole("link", { name: "Roles" })
        ).toBeNull();
        expect(
          within(sidebar).queryByRole("link", { name: "Audit log" })
        ).toBeNull();
      }

      if (role.permissions.includes("features.read")) {
        expect(
          within(sidebar).getByRole("link", { name: "Feature switches" })
        ).toBeInTheDocument();
      } else {
        expect(
          within(sidebar).queryByRole("link", { name: "Feature switches" })
        ).toBeNull();
      }
      if (role.permissions.includes("metrics.read")) {
        expect(
          within(sidebar).getByRole("link", { name: "Metrics" })
        ).toBeInTheDocument();
      } else {
        expect(
          within(sidebar).queryByRole("link", { name: "Metrics" })
        ).toBeNull();
      }
      if (
        role.permissions.includes("features.read") ||
        role.permissions.includes("metrics.read")
      ) {
        expect(within(sidebar).getByText("Operations")).toBeInTheDocument();
      } else {
        expect(within(sidebar).queryByText("Operations")).toBeNull();
      }

      const perms = new Set<string>(role.permissions);
      if (perms.has("costs.read")) {
        expect(
          within(sidebar).getByRole("link", { name: "Summary" })
        ).toBeInTheDocument();
        expect(
          within(sidebar).getByRole("link", { name: "Explorer" })
        ).toBeInTheDocument();
        expect(
          within(sidebar).getByRole("link", { name: "Plans" })
        ).toBeInTheDocument();
      } else {
        expect(
          within(sidebar).queryByRole("link", { name: "Summary" })
        ).toBeNull();
        expect(
          within(sidebar).queryByRole("link", { name: "Explorer" })
        ).toBeNull();
        expect(
          within(sidebar).queryByRole("link", { name: "Plans" })
        ).toBeNull();
      }
      if (perms.has("costs.accounts")) {
        expect(
          within(sidebar).getByRole("link", { name: "Top accounts" })
        ).toBeInTheDocument();
      } else {
        expect(
          within(sidebar).queryByRole("link", { name: "Top accounts" })
        ).toBeNull();
      }
      // People needs users.read (Step 4.1); sections without screens yet are hidden.
      if (role.permissions.includes("users.read")) {
        expect(
          within(sidebar).getByRole("link", { name: "People" })
        ).toBeInTheDocument();
      } else {
        expect(
          within(sidebar).queryByRole("link", { name: "People" })
        ).toBeNull();
      }
      // Support → Inbox (Step 4.5) needs support.read.
      if (role.permissions.includes("support.read")) {
        expect(
          within(sidebar).getByRole("link", { name: "Inbox" })
        ).toBeInTheDocument();
      } else {
        expect(
          within(sidebar).queryByRole("link", { name: "Inbox" })
        ).toBeNull();
        expect(within(sidebar).queryByText("Support")).toBeNull();
      }
      // Billing → Disputes (Step 5.1) needs billing.read.
      if (role.permissions.includes("billing.read")) {
        expect(
          within(sidebar).getByRole("link", { name: "Disputes" })
        ).toBeInTheDocument();
      } else {
        expect(
          within(sidebar).queryByRole("link", { name: "Disputes" })
        ).toBeNull();
      }
      // Billing → Adjustments (Step 5.2) needs credits.read.
      if (role.permissions.includes("credits.read")) {
        expect(
          within(sidebar).getByRole("link", { name: "Adjustments" })
        ).toBeInTheDocument();
      } else {
        expect(
          within(sidebar).queryByRole("link", { name: "Adjustments" })
        ).toBeNull();
      }
      // Costs (Steps 3.3, 3.4) shows with costs.read, costs.accounts or costs.manage.
      const hasCosts = role.permissions.some(
        (p) =>
          p === "costs.read" || p === "costs.accounts" || p === "costs.manage"
      );
      if (hasCosts)
        expect(within(sidebar).getByText("Costs")).toBeInTheDocument();
      else expect(within(sidebar).queryByText("Costs")).toBeNull();
    }
  );

  it("opens and closes the mobile navigation drawer and admin menu via keyboard and click", () => {
    mockPathname = "/admins/123";
    const owner = BUILT_IN_ROLES.find((r) => r.key === "owner")!;
    render(
      <ConsoleShell
        env="local"
        initialTheme="light"
        admin={{ name: "Ada", email: "ada@example.com", roles: ["Owner"] }}
        nav={navFor(owner.permissions)}
        signOutAction={async () => {}}
      >
        <div>Page</div>
      </ConsoleShell>
    );

    // Active sub-route highlights parent nav link.
    const sidebar = screen.getByLabelText("Sidebar");
    expect(
      within(sidebar).getByRole("link", { name: "Admins" })
    ).toHaveAttribute("aria-current", "page");

    // Open mobile drawer and close with Escape.
    fireEvent.click(
      screen.getByRole("button", { name: "Open navigation menu" })
    );
    expect(
      screen.getByRole("dialog", { name: "Navigation menu" })
    ).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Navigation menu" })
    ).toBeNull();

    // Open admin menu and verify profile, two-factor, sessions, sign out items.
    const menuTrigger = screen.getByRole("button", { name: /Ada/ });
    fireEvent.click(menuTrigger);
    const menu = screen.getByRole("menu", { name: "Account menu" });
    expect(
      within(menu).getByRole("menuitem", { name: "Profile" })
    ).toHaveAttribute("href", "/account#profile");
    expect(
      within(menu).getByRole("menuitem", { name: "Two-factor" })
    ).toHaveAttribute("href", "/account#two-factor");
    expect(
      within(menu).getByRole("menuitem", { name: "Sessions" })
    ).toHaveAttribute("href", "/account#sessions");
    expect(
      within(menu).getByRole("menuitem", { name: "Sign out" })
    ).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "Account menu" })).toBeNull();
  });
});

describe("<ThemeSwitcher>", () => {
  it("switches between light, dark, and system themes and persists cookie", () => {
    render(<ThemeSwitcher initialTheme="system" />);

    fireEvent.click(screen.getByRole("button", { name: "Dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.cookie).toContain(`${THEME_COOKIE_NAME}=dark`);
    expect(screen.getByRole("button", { name: "Dark theme" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    fireEvent.click(screen.getByRole("button", { name: "Light theme" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.cookie).toContain(`${THEME_COOKIE_NAME}=light`);

    fireEvent.click(screen.getByRole("button", { name: "System theme" }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.cookie).toContain(`${THEME_COOKIE_NAME}=system`);
  });
});
