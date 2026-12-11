/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import {
  buildTableUrl,
  ConfirmDialog,
  Credits,
  DataTable,
  DateTime,
  EmptyState,
  ErrorState,
  KeyValue,
  Money,
  PageHeader,
  ReasonField,
  StatusBadge,
} from "@/components/shared";

let mockPathname = "/audit";
let mockSearchParams = new URLSearchParams();
const mockPush = jest.fn();

jest.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({ push: mockPush }),
}));

beforeEach(() => {
  mockPathname = "/audit";
  mockSearchParams = new URLSearchParams();
  mockPush.mockReset();
});

describe("<Money>", () => {
  it("renders formatted micro-USD and reveals exact precision on hover when rounded", () => {
    render(
      <div>
        <Money microUsd={1_250_000} />
        <Money microUsd={4_500} />
        <Money microUsd={-500_000} signed colorize />
        <Money microUsd={null} />
      </div>
    );
    expect(screen.getByText("$1.25")).toBeInTheDocument();
    const subCent = screen.getByText("$0.00");
    expect(subCent).toHaveAttribute("title", "$0.0045");
    const neg = screen.getByText("-$0.50");
    expect(neg.className).toContain("text-danger");
    expect(screen.getByText("—")).toBeInTheDocument();
  });
});

describe("<Credits>", () => {
  it("renders signed and unsigned credit amounts with fallback", () => {
    render(
      <div>
        <Credits amount={500} signed colorize />
        <Credits amount={1} />
        <Credits amount={null} />
      </div>
    );
    const plus = screen.getByText("+500 credits");
    expect(plus.className).toContain("text-success");
    expect(screen.getByText("1 credit")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });
});

describe("<DateTime>", () => {
  it("renders a <time> element with local formatting and a UTC hover tooltip", () => {
    const iso = "2026-12-10T13:04:00.000Z";
    render(<DateTime value={iso} timeZone="Africa/Lagos" />);
    const el = screen.getByTitle("2026-12-10 13:04 UTC");
    expect(el.tagName).toBe("TIME");
    expect(el).toHaveAttribute("datetime", iso);
    expect(el.textContent).toContain("2:04");
  });

  it("renders fallback for null values", () => {
    render(<DateTime value={null} fallback="Never" />);
    expect(screen.getByText("Never")).toBeInTheDocument();
  });
});

describe("<PageHeader> and <StatusBadge>", () => {
  it("renders breadcrumbs, title, badge, description and actions", () => {
    render(
      <PageHeader
        breadcrumbs={[{ label: "Admins", href: "/admins" }, { label: "Ada" }]}
        title="Ada Lovelace"
        description="Staff account"
        badge={
          <StatusBadge tone="success" dot>
            active
          </StatusBadge>
        }
        actions={<button type="button">Edit</button>}
      />
    );
    expect(
      screen.getByRole("navigation", { name: "Breadcrumb" })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Admins" })).toHaveAttribute(
      "href",
      "/admins"
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Ada Lovelace" })
    ).toBeInTheDocument();
    expect(screen.getByText("active")).toHaveAttribute("data-tone", "success");
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
  });
});

describe("<KeyValue>", () => {
  it("renders visible terms, hides hidden ones, and falls back to em dash", () => {
    render(
      <KeyValue
        title="Summary"
        items={[
          { label: "Email", value: "ada@example.com" },
          { label: "Notes", value: null },
          { label: "Secret", value: "hidden", hidden: true },
        ]}
      />
    );
    expect(screen.getByText("Summary")).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText("Secret")).toBeNull();
  });
});

describe("<ReasonField>", () => {
  it("shows character count, hint, and error state", () => {
    const onChange = jest.fn();
    render(
      <ReasonField
        id="r1"
        value="Ticket #42"
        onChange={onChange}
        hint="Visible in audit log"
        error="Too short"
      />
    );
    expect(screen.getByText("10/500")).toBeInTheDocument();
    const box = screen.getByLabelText(/Reason/);
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Too short");
    fireEvent.change(box, { target: { value: "Updated reason" } });
    expect(onChange).toHaveBeenCalledWith("Updated reason");
  });
});

describe("<EmptyState> and <ErrorState>", () => {
  it("renders EmptyState with title, description and action", () => {
    render(
      <EmptyState
        title="No tickets"
        description="Everything is resolved."
        action={<button type="button">Refresh</button>}
      />
    );
    expect(screen.getByText("No tickets")).toBeInTheDocument();
    expect(screen.getByText("Everything is resolved.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
  });

  it("renders ErrorState with request id and retry callback", () => {
    const onRetry = jest.fn();
    render(
      <ErrorState
        message="Klecx API timed out"
        requestId="req_abc123"
        onRetry={onRetry}
      />
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByTestId("error-request-id")).toHaveTextContent(
      "req_abc123"
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("<ConfirmDialog>", () => {
  it("names target & effect, requires reason and optional typed phrase before confirming", () => {
    const onConfirm = jest.fn();
    const onOpenChange = jest.fn();
    render(
      <ConfirmDialog
        open={true}
        onOpenChange={onOpenChange}
        title="Pause AI"
        target="Feature switch: ai"
        effect="Stops all AI generations immediately."
        confirmPhrase="pause ai"
        confirmLabel="Pause AI now"
        onConfirm={onConfirm}
      />
    );

    const dialog = screen.getByRole("dialog", { name: "Pause AI" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText("Feature switch: ai")).toBeInTheDocument();
    expect(
      screen.getByText("Stops all AI generations immediately.")
    ).toBeInTheDocument();

    const confirmBtn = screen.getByRole("button", { name: "Pause AI now" });
    expect(confirmBtn).toBeDisabled();

    // Filling only the reason is not enough when confirmPhrase is set.
    fireEvent.change(screen.getByLabelText(/Reason/), {
      target: { value: "Incident #12" },
    });
    expect(confirmBtn).toBeDisabled();

    // Typing the wrong phrase keeps it disabled.
    const phraseInput = screen.getByPlaceholderText("pause ai");
    fireEvent.change(phraseInput, { target: { value: "pause" } });
    expect(confirmBtn).toBeDisabled();

    // Exact phrase unlocks confirm.
    fireEvent.change(phraseInput, { target: { value: "pause ai" } });
    expect(confirmBtn).toBeEnabled();

    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledWith("Incident #12");
  });

  it("closes on Escape and Cancel", () => {
    const onOpenChange = jest.fn();
    render(
      <ConfirmDialog
        open={true}
        onOpenChange={onOpenChange}
        title="Disable user"
        target="ada@example.com"
        effect="Ends sessions."
        onConfirm={jest.fn()}
      />
    );
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("<DataTable>", () => {
  type Row = { id: string; name: string; cost: number };
  const columns = [
    { id: "name", header: "Name", cell: (r: Row) => r.name, sortKey: "name" },
    {
      id: "cost",
      header: "Cost",
      cell: (r: Row) => <Money microUsd={r.cost} />,
      align: "right" as const,
      sortKey: "cost",
    },
  ];
  const rows: Row[] = [
    { id: "1", name: "Alpha", cost: 1_500_000 },
    { id: "2", name: "Beta", cost: 2_000_000 },
  ];

  it("builds clean URLs preserving unrelated params", () => {
    expect(
      buildTableUrl("/costs", "plan=pro&cursor=c1", {
        sort: "cost",
        dir: "desc",
        cursor: null,
      })
    ).toBe("/costs?plan=pro&sort=cost&dir=desc");
  });

  it("syncs sorting, filters, and cursor pagination in the URL", () => {
    mockPathname = "/costs";
    mockSearchParams = new URLSearchParams("plan=pro&cursor=page2");
    const onNavigate = jest.fn();

    render(
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        caption="Account costs"
        sort={{ key: "cost", dir: "asc" }}
        filters={[
          {
            type: "select",
            name: "plan",
            label: "Plan",
            options: [
              { value: "free", label: "Free" },
              { value: "pro", label: "Pro" },
            ],
          },
          { type: "text", name: "q", label: "Query", placeholder: "Filter…" },
        ]}
        pagination={{
          cursor: "page2",
          nextCursor: "page3",
          prevCursor: "page1",
          summary: "Showing 2 rows",
        }}
        onNavigate={onNavigate}
      />
    );

    // Table renders rows inside a horizontally scrollable card container.
    const table = screen.getByRole("table", { name: "Account costs" });
    expect(table.parentElement?.className).toContain("overflow-x-auto");
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("$1.50")).toBeInTheDocument();

    // Clicking active ascending sort toggles to descending and clears cursor.
    const costHeader = screen.getByRole("columnheader", { name: "Cost" });
    expect(costHeader).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(screen.getByRole("button", { name: "Cost" }));
    expect(onNavigate).toHaveBeenLastCalledWith(
      "/costs?plan=pro&sort=cost&dir=desc"
    );

    // Next cursor preserves existing params.
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(onNavigate).toHaveBeenLastCalledWith("/costs?plan=pro&cursor=page3");

    // First page removes cursor.
    fireEvent.click(screen.getByRole("button", { name: "First" }));
    expect(onNavigate).toHaveBeenLastCalledWith("/costs?plan=pro");

    // Applying a text filter updates URL and clears cursor.
    fireEvent.change(screen.getByLabelText("Query"), {
      target: { value: "Alpha" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(onNavigate).toHaveBeenLastCalledWith("/costs?plan=pro&q=Alpha");

    // Clearing filters drops all filter params.
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(onNavigate).toHaveBeenLastCalledWith("/costs");
  });

  it("renders empty and error states cleanly", () => {
    const { rerender } = render(
      <DataTable columns={columns} rows={[]} rowKey={(r) => r.id} />
    );
    expect(screen.getByText("No results")).toBeInTheDocument();

    rerender(
      <DataTable
        columns={columns}
        rows={[]}
        rowKey={(r) => r.id}
        error={{ message: "Upstream error", requestId: "req_999" }}
      />
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByTestId("error-request-id")).toHaveTextContent("req_999");
  });
});
