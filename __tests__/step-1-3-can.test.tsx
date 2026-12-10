/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { Can, PermissionsProvider } from "@/components/permissions/can";

describe("<Can>", () => {
  it("shows children only with the permission", () => {
    render(
      <PermissionsProvider permissions={["admins.read"]}>
        <Can permission="admins.read">
          <span>read</span>
        </Can>
        <Can permission="admins.manage" fallback={<span>no manage</span>}>
          <span>manage</span>
        </Can>
        <Can permission={["jobs.run", "admins.read"]}>
          <span>any</span>
        </Can>
      </PermissionsProvider>
    );
    expect(screen.getByText("read")).toBeInTheDocument();
    expect(screen.queryByText("manage")).toBeNull();
    expect(screen.getByText("no manage")).toBeInTheDocument();
    expect(screen.getByText("any")).toBeInTheDocument();
  });
});
