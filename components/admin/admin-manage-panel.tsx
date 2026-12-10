"use client";

import { useState } from "react";
import {
  disableAdminAction,
  enableAdminAction,
  endAdminSessionsAction,
  offerOwnershipAction,
  revokeInvitationAction,
  setAdminRolesAction,
} from "@/app/(console)/admins/actions";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/auth/form-message";
import { ReasonField } from "@/components/admin/reason-field";
import { RolePicker, type RoleOption } from "@/components/admin/role-picker";
import { useAdminAction } from "@/components/admin/use-admin-action";

type Props = {
  admin: {
    id: string;
    label: string;
    status: "INVITED" | "ACTIVE" | "DISABLED";
    roleIds: string[];
    isAdminRole: boolean;
  };
  roles: RoleOption[];
  canManage: boolean;
  canOfferOwnership: boolean;
};

/** What a manager can do to one staff account. Every action asks for a reason and, the first time in 5 minutes, a code. */
export function AdminManagePanel({
  admin,
  roles,
  canManage,
  canOfferOwnership,
}: Props) {
  return (
    <div className="flex flex-col gap-6">
      {canManage && admin.status !== "INVITED" ? (
        <ChangeRoles admin={admin} roles={roles} />
      ) : null}
      {canManage && admin.status === "ACTIVE" ? (
        <SimpleAction
          title="End all sessions"
          explain={`Signs ${admin.label} out on every device. They can sign in again.`}
          button="End their sessions"
          action={(reason) => endAdminSessionsAction(admin.id, reason)}
        />
      ) : null}
      {canManage && admin.status === "ACTIVE" ? (
        <SimpleAction
          title="Disable the account"
          explain={`${admin.label} can no longer sign in, and every session ends at once. Nothing is deleted; you can enable it again.`}
          button={`Disable ${admin.label}`}
          danger
          confirm={`Disable ${admin.label}? They will be signed out everywhere.`}
          action={(reason) => disableAdminAction(admin.id, reason)}
        />
      ) : null}
      {canManage && admin.status === "DISABLED" ? (
        <SimpleAction
          title="Enable the account"
          explain={`${admin.label} can sign in again with their password and two-factor.`}
          button={`Enable ${admin.label}`}
          action={(reason) => enableAdminAction(admin.id, reason)}
        />
      ) : null}
      {canManage && admin.status === "INVITED" ? (
        <SimpleAction
          title="Revoke the invitation"
          explain="The link stops working. Invite them again to send a new one."
          button="Revoke the invitation"
          danger
          action={(reason) => revokeInvitationAction(admin.id, reason)}
        />
      ) : null}
      {canOfferOwnership ? (
        <SimpleAction
          title="Transfer ownership"
          explain={`Offers the Owner role to ${admin.label}. They have 48 hours to accept (with their own code). When they accept, they become the Owner and you become an Admin.`}
          button={`Offer ownership to ${admin.label}`}
          danger
          confirm={`Offer ownership to ${admin.label}? Once they accept, you'll be an Admin.`}
          action={(reason) => offerOwnershipAction(admin.id, reason)}
        />
      ) : null}
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-card rounded-lg border p-4">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function ChangeRoles({
  admin,
  roles,
}: {
  admin: Props["admin"];
  roles: RoleOption[];
}) {
  const [roleIds, setRoleIds] = useState(admin.roleIds);
  const [reason, setReason] = useState("");
  const [saved, setSaved] = useState(false);
  const { run, pending, error, dialog } = useAdminAction<void>();
  return (
    <Section title="Roles">
      {dialog}
      <form
        className="mt-3 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          run(
            () => setAdminRolesAction(admin.id, roleIds, reason),
            () => {
              setSaved(true);
              setReason("");
            }
          );
        }}
      >
        <RolePicker
          roles={roles}
          selected={roleIds}
          onChange={setRoleIds}
          legend={`Roles of ${admin.label}`}
        />
        <ReasonField id="roles-reason" value={reason} onChange={setReason} />
        <FormError message={error} />
        {saved ? (
          <p role="status" className="text-success text-sm">
            Roles saved.
          </p>
        ) : null}
        <div>
          <Button type="submit" disabled={pending || roleIds.length === 0}>
            {pending ? "Saving…" : "Save roles"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function SimpleAction(props: {
  title: string;
  explain: string;
  button: string;
  danger?: boolean;
  confirm?: string;
  action: (
    reason: string
  ) => Promise<
    { ok: true; value: unknown } | { ok: false; error: string; message: string }
  >;
}) {
  const [reason, setReason] = useState("");
  const { run, pending, error, dialog } = useAdminAction<unknown>();
  const id = props.title.toLowerCase().replace(/\W+/g, "-");
  return (
    <Section title={props.title}>
      {dialog}
      <p className="text-muted-foreground mt-1 text-sm">{props.explain}</p>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (props.confirm && !window.confirm(props.confirm)) return;
          run(
            () => props.action(reason),
            () => setReason("")
          );
        }}
      >
        <ReasonField id={`${id}-reason`} value={reason} onChange={setReason} />
        <FormError message={error} />
        <div>
          <Button
            type="submit"
            variant="outline"
            className={props.danger ? "text-danger" : undefined}
            disabled={pending}
          >
            {pending ? "Working…" : props.button}
          </Button>
        </div>
      </form>
    </Section>
  );
}
