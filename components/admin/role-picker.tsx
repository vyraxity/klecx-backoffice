"use client";

export type RoleOption = {
  id: string;
  name: string;
  description: string;
  grantable: boolean;
};

/** Checkboxes for roles; roles the admin can't give are shown disabled with the reason. */
export function RolePicker({
  roles,
  selected,
  onChange,
  legend = "Roles",
}: {
  roles: RoleOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  legend?: string;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      {roles.map((r) => (
        <label
          key={r.id}
          className={`flex items-start gap-2 text-sm ${r.grantable ? "" : "opacity-60"}`}
        >
          <input
            type="checkbox"
            className="mt-1"
            checked={selected.includes(r.id)}
            disabled={!r.grantable}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...selected, r.id]
                  : selected.filter((id) => id !== r.id)
              )
            }
          />
          <span>
            <span className="font-medium">{r.name}</span>
            <span className="text-muted-foreground block text-xs">
              {r.description}
              {r.grantable
                ? ""
                : " (You can't give this role: it has permissions you don't have.)"}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
