/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PermissionsProvider } from "@/components/permissions/can";
import { PausedFeaturesBanner } from "@/components/layout/paused-features-banner";
import { FeatureSwitchesPanel } from "@/components/operations/feature-switches-panel";
import { FeatureHistoryTable } from "@/components/operations/feature-history-table";
import type {
  FeatureHistoryItemView,
  FeatureSwitchView,
} from "@/server/services/features";

const mockRefresh = jest.fn();
const mockPush = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: mockPush }),
  usePathname: () => "/operations/features",
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock("@/app/(console)/operations/features/actions", () => ({
  setFeatureSwitchAction: jest.fn(),
}));

jest.mock("@/app/(console)/actions", () => ({
  stepUpAction: jest.fn(async () => ({ ok: true })),
}));

const SAMPLE_SWITCHES: FeatureSwitchView[] = [
  {
    key: "ai",
    enabled: true,
    defaultEnabled: true,
    disabledByEnv: false,
    paused: null,
    turnedOn: null,
  },
  {
    key: "signups",
    enabled: true,
    defaultEnabled: true,
    disabledByEnv: false,
    paused: null,
    turnedOn: null,
  },
  {
    key: "webSearch",
    enabled: false,
    defaultEnabled: true,
    turnedOn: null,
    disabledByEnv: false,
    paused: {
      reason: "Approaching daily search cap",
      since: "2026-12-11T10:15:00.000Z",
      by: {
        adminId: "adm_1",
        adminName: "Ngozi Ops",
        adminEmail: "ngozi@vyraxity.example",
        userId: null,
      },
    },
  },
  {
    key: "checkout",
    enabled: false,
    defaultEnabled: true,
    turnedOn: null,
    disabledByEnv: true,
    paused: null,
  },
];

beforeEach(() => {
  mockRefresh.mockClear();
  mockPush.mockClear();
});

describe("<FeatureSwitchesPanel>", () => {
  it("shows states, env-disabled lock, pause metadata, and hides controls without features.manage", () => {
    render(
      <PermissionsProvider permissions={["features.read"]}>
        <FeatureSwitchesPanel switches={SAMPLE_SWITCHES} />
      </PermissionsProvider>
    );

    expect(screen.getByText("AI (Kill switch)")).toBeInTheDocument();
    expect(screen.getByText("Approaching daily search cap")).toBeInTheDocument();
    expect(
      screen.getByText("Ngozi Ops (ngozi@vyraxity.example)")
    ).toBeInTheDocument();
    expect(screen.getByText("Off by env")).toBeInTheDocument();
    expect(
      screen.getByText(/Off by environment variable/i)
    ).toBeInTheDocument();

    // Without features.manage, no Pause or Resume buttons are shown.
    expect(screen.queryByRole("button", { name: /^Pause$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Resume$/i })).toBeNull();
  });

  it("hides Pause/Resume on env-disabled switches even with features.manage", () => {
    render(
      <PermissionsProvider permissions={["features.read", "features.manage"]}>
        <FeatureSwitchesPanel switches={SAMPLE_SWITCHES} />
      </PermissionsProvider>
    );

    const checkoutRow = screen
      .getByText("Checkout & upgrades")
      .closest("tr")!;
    expect(within(checkoutRow).queryByRole("button", { name: /Pause|Resume/i })).toBeNull();
  });

  it("requires reason and typed confirmation 'pause ai' to pause AI, and opens step-up dialog on step_up_required", async () => {
    const onSetFeature = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        error: "step_up_required",
        message: "Enter a code from your authenticator app to continue.",
      })
      .mockResolvedValueOnce({
        ok: true,
        value: {
          key: "ai",
          enabled: false,
          disabledByEnv: false,
          paused: {
            reason: "Provider outage",
            since: "2026-12-11T12:00:00.000Z",
            byUserId: null,
            byAdminId: "adm_1",
          },
        },
      });

    render(
      <PermissionsProvider permissions={["features.read", "features.manage"]}>
        <FeatureSwitchesPanel
          switches={SAMPLE_SWITCHES}
          onSetFeature={onSetFeature}
        />
      </PermissionsProvider>
    );

    // Open Pause dialog for AI kill switch (first Pause button).
    const killSection = screen
      .getByRole("heading", { name: "AI (Kill switch)" })
      .closest("section")!;
    fireEvent.click(within(killSection).getByRole("button", { name: "Pause" }));

    const dialog = screen.getByRole("dialog", { name: "Pause AI (Kill switch)?" });
    const submitBtn = within(dialog).getByRole("button", { name: "Pause AI" });
    expect(submitBtn).toBeDisabled();

    // Typing only reason keeps submit disabled until "pause ai" is typed.
    fireEvent.change(within(dialog).getByLabelText(/Reason/i), {
      target: { value: "Provider outage" },
    });
    expect(submitBtn).toBeDisabled();

    // Typing wrong phrase keeps submit disabled.
    const phraseInput = within(dialog).getByPlaceholderText("pause ai");
    fireEvent.change(phraseInput, { target: { value: "pause" } });
    expect(submitBtn).toBeDisabled();

    // Exact phrase unlocks submit.
    fireEvent.change(phraseInput, { target: { value: "pause ai" } });
    expect(submitBtn).not.toBeDisabled();

    fireEvent.click(submitBtn);

    // Server returns step_up_required -> step-up modal opens.
    const stepUpDialog = await screen.findByRole("dialog", {
      name: "Confirm it's you",
    });
    fireEvent.change(within(stepUpDialog).getByLabelText("Code"), {
      target: { value: "123456" },
    });
    fireEvent.click(within(stepUpDialog).getByRole("button", { name: "Confirm" }));

    // Retries with the exact same idempotencyKey and payload.
    await waitFor(() => expect(onSetFeature).toHaveBeenCalledTimes(2));
    expect(onSetFeature.mock.calls[0]![0]).toMatchObject({
      key: "ai",
      enabled: false,
      reason: "Provider outage",
      confirmPhrase: "pause ai",
    });
    expect(onSetFeature.mock.calls[1]![0].idempotencyKey).toBe(
      onSetFeature.mock.calls[0]![0].idempotencyKey
    );
  });

  it("requires typed confirmation 'pause signups' for signups, and only reason for resuming", async () => {
    const onSetFeature = jest.fn().mockResolvedValue({
      ok: true,
      value: { key: "webSearch", enabled: true, disabledByEnv: false, paused: null },
    });

    render(
      <PermissionsProvider permissions={["features.read", "features.manage"]}>
        <FeatureSwitchesPanel
          switches={SAMPLE_SWITCHES}
          onSetFeature={onSetFeature}
        />
      </PermissionsProvider>
    );

    const signupsRow = screen.getByText("Sign-ups").closest("tr")!;
    fireEvent.click(within(signupsRow).getByRole("button", { name: "Pause" }));
    const signupsDialog = screen.getByRole("dialog", { name: "Pause Sign-ups?" });
    expect(
      within(signupsDialog).getByPlaceholderText("pause signups")
    ).toBeInTheDocument();
    fireEvent.click(within(signupsDialog).getByRole("button", { name: "Cancel" }));

    // Resuming webSearch requires reason only (no confirmation phrase).
    const searchRow = screen.getByText("Web search").closest("tr")!;
    fireEvent.click(within(searchRow).getByRole("button", { name: "Resume" }));
    const resumeDialog = screen.getByRole("dialog", { name: "Resume Web search?" });
    expect(within(resumeDialog).queryByPlaceholderText(/pause/i)).toBeNull();
    const resumeSubmit = within(resumeDialog).getByRole("button", {
      name: "Resume switch",
    });
    expect(resumeSubmit).toBeDisabled();
    fireEvent.change(within(resumeDialog).getByLabelText(/Reason/i), {
      target: { value: "Quota reset" },
    });
    expect(resumeSubmit).not.toBeDisabled();
    fireEvent.click(resumeSubmit);

    await waitFor(() => expect(onSetFeature).toHaveBeenCalledTimes(1));
    expect(onSetFeature.mock.calls[0]![0]).toMatchObject({
      key: "webSearch",
      enabled: true,
      reason: "Quota reset",
      confirmPhrase: undefined,
    });
  });
});

describe("<PausedFeaturesBanner>", () => {
  it("renders nothing when no switch is paused", () => {
    const { container } = render(<PausedFeaturesBanner paused={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders an alert with link to /operations/features when ai is paused", () => {
    render(
      <PausedFeaturesBanner
        paused={[
          {
            key: "ai",
            reason: "Provider outage",
            since: "2026-12-11T10:00:00.000Z",
          },
        ]}
      />
    );
    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent("AI (Kill switch) is paused — Provider outage");
    expect(
      within(banner).getByRole("link", { name: "Manage switches" })
    ).toHaveAttribute("href", "/operations/features");
  });

  it("renders a warning status banner when multiple switches are paused", () => {
    render(
      <PausedFeaturesBanner
        paused={[
          { key: "webSearch", reason: "Cap", since: "2026-12-11T10:00:00.000Z" },
          { key: "voiceInput", reason: null, since: "2026-12-11T10:05:00.000Z" },
        ]}
      />
    );
    const banner = screen.getByRole("status");
    expect(banner).toHaveTextContent(
      "2 feature switches paused: Web search, Voice input"
    );
  });
});

describe("<FeatureHistoryTable>", () => {
  it("renders history entries, empty state, and error state with request id", () => {
    const items: FeatureHistoryItemView[] = [
      {
        id: "h1",
        key: "ai",
        action: "FEATURE_PAUSED",
        reason: "Provider outage",
        by: {
          adminId: "adm_1",
          adminName: "Ngozi Ops",
          adminEmail: "ngozi@vyraxity.example",
          userId: null,
        },
        backofficeRequestId: "req-1",
        createdAt: "2026-12-11T11:00:00.000Z",
      },
    ];

    const { rerender } = render(
      <FeatureHistoryTable
        items={items}
        cursor={null}
        nextCursor={null}
        activeSwitch={null}
        error={null}
      />
    );
    expect(screen.getByText("Provider outage")).toBeInTheDocument();
    expect(screen.getByText("Paused")).toBeInTheDocument();
    expect(
      screen.getByText("Ngozi Ops (ngozi@vyraxity.example)")
    ).toBeInTheDocument();

    rerender(
      <FeatureHistoryTable
        items={[]}
        cursor={null}
        nextCursor={null}
        activeSwitch="ai"
        error={null}
      />
    );
    expect(screen.getByText("No switch changes recorded")).toBeInTheDocument();

    rerender(
      <FeatureHistoryTable
        items={[]}
        cursor={null}
        nextCursor={null}
        activeSwitch={null}
        error={{
          status: 503,
          code: "klecx_unreachable",
          message: "Klecx couldn't be reached.",
          requestId: "req-trace-99",
          klecxRequestId: null,
        }}
      />
    );
    expect(screen.getByText("Klecx couldn't be reached.")).toBeInTheDocument();
    expect(screen.getByTestId("error-request-id")).toHaveTextContent(
      "req-trace-99"
    );
  });
});

describe("<FeatureSwitchesPanel> — image generation (off by default, 2026-12-16)", () => {
  const IMAGES_OFF: FeatureSwitchView = {
    key: "imageGeneration",
    enabled: false,
    defaultEnabled: false,
    disabledByEnv: false,
    paused: null,
    turnedOn: null,
  };

  it("shows Off by default and a Turn on button that needs a reason and 'turn on images'", async () => {
    const onSetFeature = jest.fn().mockResolvedValue({
      ok: true,
      value: { ...IMAGES_OFF, enabled: true, turnedOn: null },
    });
    render(
      <PermissionsProvider permissions={["features.read", "features.manage"]}>
        <FeatureSwitchesPanel switches={[...SAMPLE_SWITCHES, IMAGES_OFF]} onSetFeature={onSetFeature} />
      </PermissionsProvider>
    );
    const row = screen.getByText("Image generation").closest("tr")!;
    expect(within(row).getByText("Off")).toBeInTheDocument();
    expect(within(row).getByText("Off by default")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /Pause|Resume/ })).toBeNull();

    fireEvent.click(within(row).getByRole("button", { name: "Turn on" }));
    const dialog = screen.getByRole("dialog", { name: "Turn on Image generation?" });
    const submit = within(dialog).getByRole("button", { name: "Turn on" });
    fireEvent.change(within(dialog).getByLabelText(/Reason/i), { target: { value: "Creem approved images" } });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByPlaceholderText("turn on images"), {
      target: { value: "turn on images" },
    });
    expect(submit).not.toBeDisabled();
    fireEvent.click(submit);
    await waitFor(() => expect(onSetFeature).toHaveBeenCalledTimes(1));
    expect(onSetFeature.mock.calls[0]![0]).toMatchObject({
      key: "imageGeneration",
      enabled: true,
      reason: "Creem approved images",
      confirmPhrase: "turn on images",
    });
  });

  it("once on, shows who turned it on and a Turn off button without a typed phrase", () => {
    const on: FeatureSwitchView = {
      ...IMAGES_OFF,
      enabled: true,
      turnedOn: {
        reason: "Creem approved images",
        since: "2026-12-16T10:00:00.000Z",
        by: { adminId: "adm_1", adminName: "Ola", adminEmail: "ola@vyraxity.example", userId: null },
      },
    };
    render(
      <PermissionsProvider permissions={["features.read", "features.manage"]}>
        <FeatureSwitchesPanel switches={[on]} />
      </PermissionsProvider>
    );
    const row = screen.getByText("Image generation").closest("tr")!;
    expect(within(row).getByText("On")).toBeInTheDocument();
    expect(within(row).getByText("Creem approved images")).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("button", { name: "Turn off" }));
    const dialog = screen.getByRole("dialog", { name: "Turn off Image generation?" });
    expect(within(dialog).queryByPlaceholderText(/turn/)).toBeNull();
  });
});
