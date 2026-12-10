"use client";

import { useState } from "react";
import Link from "next/link";
import { inviteAdminAction } from "@/app/(console)/admins/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormError } from "@/components/auth/form-message";
import { ReasonField } from "@/components/admin/reason-field";
import { RolePicker, type RoleOption } from "@/components/admin/role-picker";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { formatUtc } from "@/lib/format/date";

type Invited = {
  adminId: string;
  expiresAt: Date;
  emailSent: boolean;
  link: string | null;
};

export function InviteForm({ roles }: { roles: RoleOption[] }) {
  const [email, setEmail] = useState("");
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<Invited | null>(null);
  const { run, pending, error, dialog } = useAdminAction<Invited>();

  if (done) {
    return (
      <div role="status" className="bg-card rounded-lg border p-4 text-sm">
        <p className="font-medium">Invitation created.</p>
        {done.emailSent ? (
          <p className="text-muted-foreground mt-1">
            The link was emailed to {email}. It works once, until{" "}
            {formatUtc(done.expiresAt)}.
          </p>
        ) : (
          <>
            <p className="text-muted-foreground mt-1">
              The email couldn&apos;t be sent. Give this link to {email}{" "}
              yourself (it&apos;s shown only now, works once, until{" "}
              {formatUtc(done.expiresAt)}):
            </p>
            <code className="bg-muted mt-2 block rounded p-2 break-all">
              {done.link}
            </code>
          </>
        )}
        <Link
          href={`/admins/${done.adminId}`}
          className="mt-3 inline-block underline underline-offset-4"
        >
          Open their page
        </Link>
      </div>
    );
  }

  return (
    <form
      className="flex max-w-xl flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => inviteAdminAction({ email, roleIds, reason }), setDone);
      }}
    >
      {dialog}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="invite-email">Email</Label>
        <Input
          id="invite-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <RolePicker roles={roles} selected={roleIds} onChange={setRoleIds} />
      <ReasonField id="invite-reason" value={reason} onChange={setReason} />
      <FormError message={error} />
      <div>
        <Button type="submit" disabled={pending || roleIds.length === 0}>
          {pending ? "Inviting…" : "Send the invitation"}
        </Button>
      </div>
    </form>
  );
}
