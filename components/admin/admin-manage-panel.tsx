"use client";

import { useState } from "react";
import {
  disableAdminAction,
  enableAdminAction,
  endAdminSessionsAction,
  offerOwnershipAction,
  renewInvitationAction,
  resetAdminTwoFactorAction,
  sendAdminPasswordLinkAction,
  resendInvitationAction,
  revokeInvitationAction,
  setAdminRolesAction,
} from "@/app/(console)/admins/actions";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/auth/form-message";
import { ConfirmDialog, DateTime, ReasonField } from "@/components/shared";
import { RolePicker, type RoleOption } from "@/components/admin/role-picker";
import { useAdminAction } from "@/components/admin/use-admin-action";

type Props = {
  admin: {
    id: string;
    label: string;
    status: "INVITED" | "ACTIVE" | "DISABLED";
    roleIds: string[];
    isAdminRole: boolean;
    invitationState: "pending" | "expired" | "none";
    twoFactorEnabled: boolean;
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
        <PasswordLinkAction
          label={admin.label}
          action={(reason) => sendAdminPasswordLinkAction(admin.id, reason)}
        />
      ) : null}
      {canManage && admin.status === "ACTIVE" && admin.twoFactorEnabled ? (
        <ConfirmedAction
          title="Reset two-factor"
          target={admin.label}
          explain={`For a lost or replaced phone: removes ${admin.label}'s authenticator and backup codes and signs them out everywhere. Their next sign-in with their password asks them to set up two-factor again. Check who is asking first (a call or a message you know is theirs), not only an email.`}
          button="Reset two-factor"
          action={(reason) => resetAdminTwoFactorAction(admin.id, reason)}
        />
      ) : null}
      {canManage && admin.status === "ACTIVE" ? (
        <ConfirmedAction
          title="Disable the account"
          target={admin.label}
          explain={`${admin.label} can no longer sign in, and every session ends at once. Nothing is deleted; you can enable it again.`}
          button={`Disable ${admin.label}`}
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
      {canManage && admin.invitationState !== "none" ? (
        // One element for both states, so the result stays on screen when a
        // renewal turns the invitation back to pending.
        admin.invitationState === "pending" ? (
          <ReissueInvitation
            title="Resend the invitation email"
            explain={`Sends ${admin.label} a new link by email, for when the first one didn't arrive. It expires at the same time as the first one, which stops working.`}
            button="Resend the email"
            action={(reason) => resendInvitationAction(admin.id, reason)}
          />
        ) : (
          <ReissueInvitation
            title="Renew the invitation"
            explain={`The invitation expired before ${admin.label} accepted it. Renewing sends a new link, valid for another 48 hours, with the same roles.`}
            button="Renew and send"
            action={(reason) => renewInvitationAction(admin.id, reason)}
          />
        )
      ) : null}
      {canManage && admin.invitationState !== "none" ? (
        <ConfirmedAction
          title="Revoke the invitation"
          target={admin.label}
          explain="The link stops working. Invite them again to send a new one."
          button="Revoke the invitation"
          action={(reason) => revokeInvitationAction(admin.id, reason)}
        />
      ) : null}
      {canOfferOwnership ? (
        <ConfirmedAction
          title="Transfer ownership"
          target={admin.label}
          explain={`Offers the Owner role to ${admin.label}. They have 48 hours to accept (with their own code). When they accept, they become the Owner and you become an Admin.`}
          button={`Offer ownership to ${admin.label}`}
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
    <section className="bg-card rounded-lg border p-4 sm:p-5">
      <h2 className="text-sm font-semibold">{title}</h2>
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

type Reissued = { expiresAt: Date; emailSent: boolean; link: string | null };

/** Resend or renew: like SimpleAction, but says where the new link went (or shows it if the email failed). */
function ReissueInvitation(props: {
  title: string;
  explain: string;
  button: string;
  action: (
    reason: string
  ) => Promise<
    | { ok: true; value: Reissued }
    | { ok: false; error: string; message: string }
  >;
}) {
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<Reissued | null>(null);
  const { run, pending, error, dialog } = useAdminAction<Reissued>();
  const id = props.title.toLowerCase().replace(/\W+/g, "-");
  return (
    <Section title={props.title}>
      {dialog}
      <p className="text-muted-foreground mt-1 text-sm">{props.explain}</p>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setResult(null);
          run(
            () => props.action(reason),
            (value) => {
              setResult(value);
              setReason("");
            }
          );
        }}
      >
        <ReasonField id={`${id}-reason`} value={reason} onChange={setReason} />
        <FormError message={error} />
        {result?.emailSent ? (
          <p role="status" className="text-success text-sm">
            Sent. The new link expires on <DateTime value={result.expiresAt} />.
          </p>
        ) : null}
        {result && !result.emailSent && result.link ? (
          <div role="status" className="text-sm">
            <p className="text-warning">
              The email couldn&apos;t be sent. Give them this link another way
              (it works once):
            </p>
            <code className="bg-muted mt-1 block rounded p-2 break-all">
              {result.link}
            </code>
          </div>
        ) : null}
        <div>
          <Button type="submit" variant="outline" disabled={pending}>
            {pending ? "Sending…" : props.button}
          </Button>
        </div>
      </form>
    </Section>
  );
}

/** Emails a link to set a new password; says whether the email went out (the link itself is never shown here). */
function PasswordLinkAction(props: {
  label: string;
  action: (
    reason: string
  ) => Promise<
    | { ok: true; value: { expiresAt: Date; emailSent: boolean } }
    | { ok: false; error: string; message: string }
  >;
}) {
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<{
    expiresAt: Date;
    emailSent: boolean;
  } | null>(null);
  const { run, pending, error, dialog } = useAdminAction<{
    expiresAt: Date;
    emailSent: boolean;
  }>();
  return (
    <Section title="Send a new password link">
      {dialog}
      <p className="text-muted-foreground mt-1 text-sm">
        {`For a forgotten password: emails ${props.label} a link to set a new one, valid 1 hour and usable once. Their two-factor stays, so the link alone doesn't sign anyone in. Setting the password signs them out everywhere.`}
      </p>
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setResult(null);
          run(
            () => props.action(reason),
            (value) => {
              setResult(value);
              setReason("");
            }
          );
        }}
      >
        <ReasonField
          id="password-link-reason"
          value={reason}
          onChange={setReason}
        />
        <FormError message={error} />
        {result?.emailSent ? (
          <p role="status" className="text-success text-sm">
            Sent. The link expires at <DateTime value={result.expiresAt} />.
          </p>
        ) : null}
        {result && !result.emailSent ? (
          <p role="status" className="text-warning text-sm">
            The email couldn&apos;t be sent. Try again in a few minutes; the
            link is never shown here.
          </p>
        ) : null}
        <div>
          <Button type="submit" variant="outline" disabled={pending}>
            {pending ? "Sending…" : "Send the link"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

/** High-impact or destructive action gated by ConfirmDialog (names target, effect, and requires reason). */
function ConfirmedAction(props: {
  title: string;
  target: string;
  explain: string;
  button: string;
  action: (
    reason: string
  ) => Promise<
    { ok: true; value: unknown } | { ok: false; error: string; message: string }
  >;
}) {
  const [open, setOpen] = useState(false);
  const { run, pending, error, setError, dialog } = useAdminAction<unknown>();
  return (
    <Section title={props.title}>
      {dialog}
      <p className="text-muted-foreground mt-1 text-sm">{props.explain}</p>
      <div className="mt-3">
        <Button
          type="button"
          variant="outline"
          className="text-danger"
          disabled={pending}
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
        >
          {props.button}
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={props.title}
        target={props.target}
        effect={props.explain}
        confirmLabel={props.button}
        tone="danger"
        pending={pending}
        error={error}
        onConfirm={(reason) => {
          // The dialog stays open until the action is done, so a refusal's
          // message is shown in it (and a step-up prompt opens above it).
          run(
            () => props.action(reason),
            () => setOpen(false)
          );
        }}
      />
    </Section>
  );
}

function SimpleAction(props: {
  title: string;
  explain: string;
  button: string;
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
          run(
            () => props.action(reason),
            () => setReason("")
          );
        }}
      >
        <ReasonField id={`${id}-reason`} value={reason} onChange={setReason} />
        <FormError message={error} />
        <div>
          <Button type="submit" variant="outline" disabled={pending}>
            {pending ? "Working…" : props.button}
          </Button>
        </div>
      </form>
    </Section>
  );
}
