import type { Permission } from "@/lib/permissions/catalog";

/**
 * The person page's **Actions** menu (guide Step 4.2): which actions exist,
 * the permission each needs, whether it asks for step-up (A3: everything
 * under `users.security`), and which ones make sense for the person's
 * current state. Pure, so the menu and the server agree and it is tested on
 * its own. The server (`server/services/account-actions.ts`) checks the
 * permission and step-up again, and Klecx checks the permission a third time.
 */
export const ACCOUNT_ACTION_KINDS = [
  "suspend",
  "unsuspend",
  "freeze_credits",
  "unfreeze_credits",
  "reset_username_limit",
  "rename_username",
  "reset_two_factor",
  "revoke_sessions",
] as const;

export type AccountActionKind = (typeof ACCOUNT_ACTION_KINDS)[number];

export type AccountActionDef = {
  kind: AccountActionKind;
  label: string;
  /** What happens, shown in the confirmation dialog. */
  effect: string;
  permission: Permission;
  stepUp: boolean;
  /** Shown in red (blocks the person or removes a protection). */
  destructive: boolean;
  /** The backoffice audit action. */
  auditAction: string;
};

export const ACCOUNT_ACTIONS: Record<AccountActionKind, AccountActionDef> = {
  suspend: {
    kind: "suspend",
    label: "Suspend account",
    effect:
      "The person can't sign in and every session ends now. Nothing is deleted. You can also freeze their credits.",
    permission: "users.moderate",
    stepUp: false,
    destructive: true,
    auditAction: "user.suspended",
  },
  unsuspend: {
    kind: "unsuspend",
    label: "Unsuspend account",
    effect: "The person can sign in again. Frozen credits stay frozen.",
    permission: "users.moderate",
    stepUp: false,
    destructive: false,
    auditAction: "user.unsuspended",
  },
  freeze_credits: {
    kind: "freeze_credits",
    label: "Freeze credits",
    effect:
      "Nothing can spend this account's credits: their own AI calls and those of members in their workspaces are refused.",
    permission: "users.moderate",
    stepUp: false,
    destructive: true,
    auditAction: "user.credits_frozen",
  },
  unfreeze_credits: {
    kind: "unfreeze_credits",
    label: "Unfreeze credits",
    effect: "The account's credits can be spent again.",
    permission: "users.moderate",
    stepUp: false,
    destructive: false,
    auditAction: "user.credits_unfrozen",
  },
  reset_username_limit: {
    kind: "reset_username_limit",
    label: "Reset username limit",
    effect:
      "The person can change their username themselves once more (Settings → Profile).",
    permission: "users.profile",
    stepUp: false,
    destructive: false,
    auditAction: "user.username_limit_reset",
  },
  rename_username: {
    kind: "rename_username",
    label: "Rename username",
    effect:
      "Gives the person a new username now and emails them. It doesn't use up their own change; existing mentions keep pointing to them.",
    permission: "users.profile",
    stepUp: false,
    destructive: false,
    auditAction: "user.username_renamed",
  },
  reset_two_factor: {
    kind: "reset_two_factor",
    label: "Reset two-factor",
    effect:
      "Removes two-factor sign-in (authenticator, backup codes, trusted devices) so the person can sign in with their password and turn it on again. They are emailed.",
    permission: "users.security",
    stepUp: true,
    destructive: true,
    auditAction: "user.two_factor_reset",
  },
  revoke_sessions: {
    kind: "revoke_sessions",
    label: "End all sessions",
    effect:
      "Signs the person out on every device now. They can sign in again.",
    permission: "users.security",
    stepUp: true,
    destructive: true,
    auditAction: "user.sessions_revoked",
  },
};

/** What the menu needs to know about the person (from Klecx's account page). */
export type AccountActionState = {
  deleted: boolean;
  suspended: boolean;
  creditsFrozen: boolean;
  hasCreditAccount: boolean;
  twoFactorEnabled: boolean;
  activeSessions: number;
  /** Undefined when Klecx doesn't report it (older Klecx). */
  usernameChangeCount: number | undefined;
};

/** Whether an action applies to the person as they are now. */
export function actionApplies(
  kind: AccountActionKind,
  s: AccountActionState
): boolean {
  switch (kind) {
    case "suspend":
      return !s.suspended && !s.deleted;
    case "unsuspend":
      return s.suspended;
    case "freeze_credits":
      return s.hasCreditAccount && !s.creditsFrozen;
    case "unfreeze_credits":
      return s.creditsFrozen;
    case "reset_username_limit":
      return !s.deleted && (s.usernameChangeCount ?? 1) > 0;
    case "rename_username":
      return !s.deleted;
    case "reset_two_factor":
      return s.twoFactorEnabled;
    case "revoke_sessions":
      return s.activeSessions > 0;
  }
}

/** The actions to show this admin for this person, in menu order. */
export function accountActionsFor(
  permissions: Iterable<string>,
  state: AccountActionState
): AccountActionDef[] {
  const held = new Set(permissions);
  return ACCOUNT_ACTION_KINDS.map((k) => ACCOUNT_ACTIONS[k]).filter(
    (a) => held.has(a.permission) && actionApplies(a.kind, state)
  );
}

/** Same bounds as Klecx (`suspendUserSchema`, `adminResetTwoFactorSchema`). */
export const REASON_MIN = 3;
export const REASON_MAX = 500;
export const IDENTITY_CHECK_MIN = 10;
export const IDENTITY_CHECK_MAX = 1000;
/** Klecx's `validateUsernameFormat()` shape (it also refuses reserved and blocked names). */
export const USERNAME_PATTERN = /^[a-z][a-z0-9_]{2,29}$/;
