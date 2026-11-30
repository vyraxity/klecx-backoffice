/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { EnvironmentBadge } from "@/components/layout/environment-badge";

describe("EnvironmentBadge", () => {
  it.each([
    ["local", "LOCAL", "bg-env-local"],
    ["preview", "PREVIEW", "bg-env-preview"],
    ["production", "PRODUCTION", "bg-env-production"],
  ] as const)("shows %s as %s", (env, label, cls) => {
    render(<EnvironmentBadge env={env} />);
    const badge = screen.getByText(label);
    expect(badge).toHaveClass(cls);
    expect(badge).toHaveAttribute("data-env", env);
  });
});
