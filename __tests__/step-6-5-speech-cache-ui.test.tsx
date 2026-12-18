/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DeleteSpeechCacheButton } from "@/components/operations/delete-speech-cache-button";
import { CopyCacheKeyButton } from "@/components/operations/copy-cache-key-button";

const mockDeleteAction = jest.fn();
const mockRefresh = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

jest.mock("@/app/(console)/actions", () => ({ stepUpAction: jest.fn(async () => ({ ok: true })) }));

jest.mock("@/app/(console)/operations/speech-cache/actions", () => ({
  deleteSpeechCacheAction: (...args: unknown[]) => mockDeleteAction(...args),
}));

const SAMPLE_KEY =
  "c3a9f74e8120d4b6a1e5c829047df13b62e8a0194bc57d2f3e81094ca72b5d01";

beforeAll(() => {
  if (!globalThis.crypto?.randomUUID) {
    Object.defineProperty(globalThis, "crypto", { value: { randomUUID: () => "uuid-test" } });
  }
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe("Step 6.5 — Read-aloud cache UI components", () => {
  it("opens confirmation dialog naming key and voice, requires a reason, and submits with idempotency key", async () => {
    mockDeleteAction.mockResolvedValueOnce({
      ok: true,
      value: { key: SAMPLE_KEY, message: "Deleted" },
    });

    render(
      <DeleteSpeechCacheButton cacheKey={SAMPLE_KEY} voiceId="Achird" />
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(
      await screen.findByRole("heading", {
        name: "Delete cached read-aloud clip",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/c3a9f74e8120… · Voice 25 \(Achird\)/)
    ).toBeInTheDocument();

    const confirmBtn = screen.getByRole("button", { name: "Delete clip" });
    expect(confirmBtn).toBeDisabled();

    const reasonInput = screen.getByRole("textbox", { name: /reason/i });
    fireEvent.change(reasonInput, {
      target: { value: "Listener reported garbled pronunciation" },
    });
    expect(confirmBtn).toBeEnabled();

    fireEvent.click(confirmBtn);
    await waitFor(() =>
      expect(mockDeleteAction).toHaveBeenCalledWith({
        key: SAMPLE_KEY,
        reason: "Listener reported garbled pronunciation",
        idempotencyKey: expect.any(String),
      })
    );
    expect(mockRefresh).toHaveBeenCalled();
  });

  it("copies the full 64-character diagnostic ID from the table row", async () => {
    const writeText = jest.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<CopyCacheKeyButton cacheKey={SAMPLE_KEY} />);
    fireEvent.click(
      screen.getByRole("button", {
        name: `Copy diagnostic ID ${SAMPLE_KEY.slice(0, 12)}`,
      })
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SAMPLE_KEY));
  });
});
