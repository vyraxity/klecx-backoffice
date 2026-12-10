import { Label } from "@/components/ui/label";

/** The reason every write records in the audit log (guide A7 rule 5). */
export function ReasonField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Reason (kept in the audit log)</Label>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        maxLength={500}
        rows={2}
        className="bg-card rounded-md border px-3 py-2 text-sm"
      />
    </div>
  );
}
