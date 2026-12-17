/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemberLimitGraceActionButton } from "@/components/people/member-limit-grace-action-button";

const mockRefresh = jest.fn();
const mockAction = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

jest.mock("@/app/(console)/people/member-limit-graces/actions", () => ({
  memberLimitGraceAction: (...args: unknown[]) => mockAction(...args),
}));

jest.mock("@/app/(console)/actions", () => ({
  stepUpAction: jest.fn(async () => ({ ok: true })),
}));

beforeAll(() => {
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(globalThis, "crypto", {
      value: { randomUUID: () => "uuid-test" },
    });
  }
});

beforeEach(() => {
  mockRefresh.mockReset();
  mockAction.mockReset();
});

describe("MemberLimitGraceActionButton (Step 4.6)", () => {
  it("opens Extend dialog, validates days (1–30) and reason, submits, and refreshes", async () => {
    mockAction.mockResolvedValue({
      ok: true,
      value: { message: "Grace period extended by 14 days." },
    });

    render(
      <MemberLimitGraceActionButton
        kind="extend"
        userId="usr_demo"
        target="Demo Person (demo@example.com)"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Extend" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    const daysInput = screen.getByLabelText(/Days to add/i);
    fireEvent.change(daysInput, { target: { value: "45" } });
    const reasonInput = screen.getByLabelText(/Reason/i);
    fireEvent.change(reasonInput, { target: { value: "Giving team time to upgrade" } });

    const confirmButtons = screen.getAllByRole("button", { name: "Extend" });
    const submitBtn = confirmButtons[confirmButtons.length - 1]!;
    expect(submitBtn).toBeDisabled();

    fireEvent.change(daysInput, { target: { value: "14" } });
    expect(submitBtn).not.toBeDisabled();
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockAction).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "extend",
          userId: "usr_demo",
          days: 14,
          reason: "Giving team time to upgrade",
        })
      );
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Grace period extended by 14 days."
    );
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("opens Restore dialog, submits with reason, and refreshes", async () => {
    mockAction.mockResolvedValue({
      ok: true,
      value: { message: "Restored 2 suspended memberships and cleared the grace period." },
    });

    render(
      <MemberLimitGraceActionButton
        kind="restore"
        userId="usr_demo"
        target="Demo Person (demo@example.com)"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    const reasonInput = screen.getByLabelText(/Reason/i);
    fireEvent.change(reasonInput, { target: { value: "Owner upgraded plan" } });

    const confirmButtons = screen.getAllByRole("button", { name: "Restore" });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]!);

    await waitFor(() => {
      expect(mockAction).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "restore",
          userId: "usr_demo",
          reason: "Owner upgraded plan",
        })
      );
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Restored 2 suspended memberships and cleared the grace period."
    );
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });
});
