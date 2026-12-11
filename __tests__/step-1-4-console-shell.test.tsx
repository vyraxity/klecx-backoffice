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
          signOutAction={async () => {}}
        >
          <div>Body content</div>
        </ConsoleShell>
      );

      // Environment badge always shown.
      expect(screen.getByText("PREVIEW")).toBeInTheDocument();

      // Disabled global search placeholder until Step 4.1.
      const search = screen.getByRole("searchbox");
      expect(search).toBeDisabled();

      // Sidebar shows only permitted items and hides empty sections.
      const sidebar = screen.getByLabelText("Sidebar");
      expect(within(sidebar).getByRole("link", { name: "Overview" })).toHaveAttribute(
        "aria-current",
        "page"
      );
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
        expect(within(sidebar).queryByRole("link", { name: "Admins" })).toBeNull();
        expect(within(sidebar).queryByRole("link", { name: "Roles" })).toBeNull();
        expect(
          within(sidebar).queryByRole("link", { name: "Audit log" })
        ).toBeNull();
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
        expect(within(sidebar).queryByRole("link", { name: "Summary" })).toBeNull();
        expect(within(sidebar).queryByRole("link", { name: "Explorer" })).toBeNull();
        expect(within(sidebar).queryByRole("link", { name: "Plans" })).toBeNull();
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
      if (!perms.has("costs.read") && !perms.has("costs.accounts")) {
        expect(within(sidebar).queryByText("Costs")).toBeNull();
      }

      // Sections without screens yet are hidden.
      for (const emptyGroup of [
        "People",
        "Support",
        "Billing",
        "Operations",
      ]) {
        expect(within(sidebar).queryByText(emptyGroup)).toBeNull();
      }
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
    expect(within(sidebar).getByRole("link", { name: "Admins" })).toHaveAttribute(
      "aria-current",
      "page"
    );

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
    expect(within(menu).getByRole("menuitem", { name: "Profile" })).toHaveAttribute(
      "href",
      "/account#profile"
    );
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
    expect(
      screen.getByRole("button", { name: "Dark theme" })
    ).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Light theme" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.cookie).toContain(`${THEME_COOKIE_NAME}=light`);

    fireEvent.click(screen.getByRole("button", { name: "System theme" }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(document.cookie).toContain(`${THEME_COOKIE_NAME}=system`);
  });
});
