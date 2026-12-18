/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RunJobButton } from "@/components/jobs/run-job-button";
import { runJobAction } from "@/app/(console)/operations/jobs/actions";

const refresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: jest.fn() }),
  usePathname: () => "/operations/jobs",
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/app/(console)/operations/jobs/actions", () => ({ runJobAction: jest.fn() }));
jest.mock("@/app/(console)/actions", () => ({ stepUpAction: jest.fn(async () => ({ ok: true })) }));

const action = runJobAction as jest.Mock;

beforeAll(() => {
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(globalThis, "crypto", { value: { randomUUID: () => "uuid-test" } });
  }
});
beforeEach(() => {
  action.mockReset();
  refresh.mockReset();
});

describe("Step 6.4 — Run now", () => {
  it("names the job, needs a reason, runs it and refreshes the page with the result", async () => {
    action.mockResolvedValue({ ok: true, value: { message: "Done in 640 ms: deleted 0.", status: "SUCCEEDED", runId: "r1" } });
    render(<RunJobButton job="prune-job-runs" erasesData={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Run now" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("prune-job-runs");
    expect(screen.getByRole("dialog")).toHaveTextContent("Deletes job history older than 30 days.");
    const confirm = screen.getAllByRole("button", { name: "Run now" }).at(-1)!;
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "after the fix" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0][0]).toMatchObject({ job: "prune-job-runs", reason: "after the fix", confirm: undefined });
    expect(await screen.findByRole("status")).toHaveTextContent("Done in 640 ms");
    expect(refresh).toHaveBeenCalled();
  });

  it("an erasing job says so and needs its name typed", async () => {
    action.mockResolvedValue({ ok: true, value: { message: "Done.", status: "SUCCEEDED", runId: "r2" } });
    render(<RunJobButton job="delete-accounts" erasesData />);
    fireEvent.click(screen.getByRole("button", { name: "Run now" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("can't be undone");
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "restore window over" } });
    const confirm = screen.getAllByRole("button", { name: "Run now" }).at(-1)!;
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Type/), { target: { value: "delete-accounts" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0][0]).toMatchObject({ job: "delete-accounts", confirm: "delete-accounts" });
  });
});
