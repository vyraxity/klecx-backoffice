/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AccountActionsMenu } from "@/components/people/account-actions-menu";
import { RenameUsernameButton } from "@/components/people/rename-username-button";
import { accountAction } from "@/app/(console)/people/[userId]/account-actions";
import { isNavItemActive } from "@/components/layout/sidebar-nav";
import { navFor } from "@/lib/permissions/nav";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: jest.fn() }),
  usePathname: () => "/people/usr_1",
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/app/(console)/people/[userId]/account-actions", () => ({
  accountAction: jest.fn(),
}));
jest.mock("@/app/(console)/actions", () => ({
  stepUpAction: jest.fn(async () => ({ ok: true })),
}));

const action = accountAction as jest.Mock;

beforeAll(() => {
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(globalThis, "crypto", {
      value: { randomUUID: () => "uuid-test" },
    });
  }
});
beforeEach(() => {
  action.mockReset();
  mockRefresh.mockReset();
});

describe("Step 4.2 — Actions menu", () => {
  it("renders nothing without actions", () => {
    const { container } = render(<AccountActionsMenu userId="usr_1" target="a@example.com" kinds={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lists only the given actions and suspends with 'also freeze credits'", async () => {
    action.mockResolvedValue({ ok: true, value: { kind: "suspend", message: "Account suspended and credits frozen." } });
    render(
      <AccountActionsMenu userId="usr_1" target="a@example.com · usr_1" kinds={["suspend", "revoke_sessions"]} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    const items = screen.getAllByRole("menuitem").map((i) => i.textContent);
    expect(items).toEqual(["Suspend account", "End all sessions"]);

    fireEvent.click(screen.getByRole("menuitem", { name: "Suspend account" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("a@example.com · usr_1");
    const confirm = screen.getByRole("button", { name: "Suspend account" });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Also freeze their credits" }));
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "ab" } });
    expect(confirm).toBeDisabled(); // 3 characters at least
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Card testing" } });
    fireEvent.click(confirm);

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0][0]).toMatchObject({
      kind: "suspend",
      userId: "usr_1",
      reason: "Card testing",
      freezeCredits: true,
      idempotencyKey: expect.any(String),
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Account suspended and credits frozen.");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reset two-factor needs the identity-check note", async () => {
    action.mockResolvedValue({ ok: true, value: { kind: "reset_two_factor", message: "Two-factor removed." } });
    render(<AccountActionsMenu userId="usr_1" target="a@example.com" kinds={["reset_two_factor"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Reset two-factor" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("authenticator code");
    const confirm = screen.getByRole("button", { name: "Reset two-factor" });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Lost phone" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("How did you verify who they are?"), {
      target: { value: "Video call, confirmed last payment date" },
    });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(action).toHaveBeenCalled());
    expect(action.mock.calls[0][0]).toMatchObject({
      kind: "reset_two_factor",
      identityCheck: "Video call, confirmed last payment date",
    });
  });

  it("shows the server's refusal in the dialog", async () => {
    action.mockResolvedValue({ ok: false, error: "unexpected", message: "Username is already taken. (request r1)" });
    render(<AccountActionsMenu userId="usr_1" target="a@example.com" kinds={["rename_username"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename username" }));
    const confirm = screen.getByRole("button", { name: "Rename username" });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Ticket 4" } });
    fireEvent.change(screen.getByLabelText("New username"), { target: { value: "1bad" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("New username"), { target: { value: "@Taken_Name" } });
    fireEvent.click(confirm);
    expect(await screen.findByText("Username is already taken. (request r1)")).toBeInTheDocument();
    expect(action.mock.calls[0][0]).toMatchObject({ kind: "rename_username", username: "taken_name" });
  });
});

describe("Step 4.2 — Reserved usernames", () => {
  it("Rename sends the cleaned username", async () => {
    action.mockResolvedValue({ ok: true, value: { kind: "rename_username", message: "ok" } });
    render(<RenameUsernameButton userId="usr_2" target="@all · usr_2" />);
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByLabelText("New username"), { target: { value: " Ada_K " } });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Reserved name" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Rename" }).at(-1)!);
    await waitFor(() => expect(action).toHaveBeenCalled());
    expect(action.mock.calls[0][0]).toMatchObject({ kind: "rename_username", userId: "usr_2", username: "ada_k" });
  });

  it("is in the People nav group with users.read, and People isn't highlighted on it", () => {
    const people = navFor(new Set(["users.read"])).find((s) => s.group === "People")!;
    expect(people.items.map((i) => i.href)).toEqual([
      "/people",
      "/people/reserved-usernames",
      "/people/member-limit-graces",
    ]);
    const [p] = people.items;
    expect(isNavItemActive("/people/reserved-usernames", p!.href, p!.exact, p!.exclude)).toBe(false);
    expect(isNavItemActive("/people/usr_1/costs", p!.href, p!.exact, p!.exclude)).toBe(true);
  });
});
