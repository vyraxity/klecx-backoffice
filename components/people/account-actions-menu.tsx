"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { accountAction } from "@/app/(console)/people/[userId]/account-actions";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  ACCOUNT_ACTIONS,
  IDENTITY_CHECK_MAX,
  IDENTITY_CHECK_MIN,
  REASON_MIN,
  USERNAME_PATTERN,
  type AccountActionKind,
} from "@/lib/people/account-actions";

export type AccountActionsMenuProps = {
  userId: string;
  /** How the person is named in the dialogs (email, or the masked email / id without `users.pii`). */
  target: string;
  /** The actions this admin may take on this person now (`accountActionsFor()`). */
  kinds: readonly AccountActionKind[];
};

/**
 * The person page's **Actions** menu (guide Step 4.2). Each item opens a
 * confirmation that names the person and the effect and asks for a reason;
 * Suspend offers "also freeze credits", Rename asks for the new username and
 * Reset two-factor for the identity-check note. Step-up is asked by the
 * server when needed (`useAdminAction()`).
 */
export function AccountActionsMenu({ userId, target, kinds }: AccountActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<AccountActionKind | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [freeze, setFreeze] = useState(false);
  const [username, setUsername] = useState("");
  const [identityCheck, setIdentityCheck] = useState("");
  const idempotencyKey = useRef<string>("");
  const { run, pending, error, setError, dialog } = useAdminAction<{ message: string }>();
  const menuId = useId();
  const fieldId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const items = () => [
    ...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []),
  ];

  // Menu-button pattern (same as the admin menu): arrows, Home/End, Escape.
  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (e.key === "Tab") {
        setOpen(false);
        return;
      }
      const list = items();
      if (list.length === 0) return;
      const at = list.indexOf(document.activeElement as HTMLElement);
      let next: number | null = null;
      if (e.key === "ArrowDown") next = at < 0 ? 0 : (at + 1) % list.length;
      else if (e.key === "ArrowUp") next = at < 0 ? list.length - 1 : (at - 1 + list.length) % list.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = list.length - 1;
      if (next !== null) {
        e.preventDefault();
        list[next]!.focus();
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (kinds.length === 0) return null;

  function choose(kind: AccountActionKind) {
    setOpen(false);
    setError(null);
    setDone(null);
    setFreeze(false);
    setUsername("");
    setIdentityCheck("");
    // One key per opened form: a retry after step-up never acts twice.
    idempotencyKey.current = crypto.randomUUID();
    setActive(kind);
  }

  const def = active ? ACCOUNT_ACTIONS[active] : null;
  const cleanUsername = username.trim().toLowerCase().replace(/^@/, "");
  const fieldsValid =
    active === "rename_username"
      ? USERNAME_PATTERN.test(cleanUsername)
      : active === "reset_two_factor"
        ? identityCheck.trim().length >= IDENTITY_CHECK_MIN
        : true;

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className="hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors"
      >
        Actions
        <ChevronDown
          aria-hidden="true"
          className={cn("text-muted-foreground h-3.5 w-3.5 transition-transform", open && "rotate-180")}
        />
      </button>

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Account actions"
          className="bg-card text-card-foreground absolute end-0 z-40 mt-1.5 w-56 rounded-lg border py-1 shadow-lg"
        >
          {kinds.map((k) => {
            const a = ACCOUNT_ACTIONS[k];
            return (
              <button
                key={k}
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => choose(k)}
                className={cn(
                  "hover:bg-muted flex w-full items-center px-3 py-2 text-start text-sm transition-colors",
                  a.destructive && "text-danger"
                )}
              >
                {a.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {done ? (
        <p role="status" className="text-muted-foreground absolute end-0 mt-1.5 w-64 text-end text-xs">
          {done}
        </p>
      ) : null}

      {def ? (
        <ConfirmDialog
          open={active !== null}
          onOpenChange={(o) => {
            if (!o) setActive(null);
          }}
          title={def.label}
          target={target}
          effect={def.effect + (def.stepUp ? " You'll be asked for an authenticator code." : "")}
          tone={def.destructive ? "danger" : "default"}
          confirmLabel={def.label}
          reasonMinLength={REASON_MIN}
          fieldsValid={fieldsValid}
          pending={pending}
          error={error}
          onConfirm={(reason) => {
            const base = { userId, reason, idempotencyKey: idempotencyKey.current };
            const req =
              def.kind === "suspend"
                ? { ...base, kind: "suspend" as const, freezeCredits: freeze }
                : def.kind === "rename_username"
                  ? { ...base, kind: "rename_username" as const, username: cleanUsername }
                  : def.kind === "reset_two_factor"
                    ? { ...base, kind: "reset_two_factor" as const, identityCheck: identityCheck.trim() }
                    : { ...base, kind: def.kind };
            run(
              () => accountAction(req),
              (value) => {
                setActive(null);
                setDone(value.message);
              }
            );
          }}
        >
          {def.kind === "suspend" ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={freeze}
                onChange={(e) => setFreeze(e.target.checked)}
                disabled={pending}
                className="h-4 w-4"
              />
              Also freeze their credits
            </label>
          ) : null}
          {def.kind === "rename_username" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={fieldId}>New username</Label>
              <Input
                id={fieldId}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="new_username"
                autoComplete="off"
                spellCheck={false}
                maxLength={31}
                disabled={pending}
                aria-describedby={`${fieldId}-hint`}
              />
              <p id={`${fieldId}-hint`} className="text-muted-foreground text-xs">
                3–30 characters: lowercase letters, digits and underscores, starting with a letter. Klecx also
                refuses reserved and taken names.
              </p>
            </div>
          ) : null}
          {def.kind === "reset_two_factor" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={fieldId}>How did you verify who they are?</Label>
              <textarea
                id={fieldId}
                value={identityCheck}
                onChange={(e) => setIdentityCheck(e.target.value)}
                rows={3}
                maxLength={IDENTITY_CHECK_MAX}
                disabled={pending}
                aria-describedby={`${fieldId}-hint`}
                className="bg-card placeholder:text-muted-foreground rounded-md border px-3 py-2 text-sm disabled:opacity-50"
              />
              <p id={`${fieldId}-hint`} className="text-muted-foreground text-xs">
                Required (at least {IDENTITY_CHECK_MIN} characters), e.g. &ldquo;wrote from the account&rsquo;s address,
                confirmed plan and last payment date&rdquo;. Kept in Klecx&rsquo;s audit log, not shown to the person.
              </p>
            </div>
          ) : null}
        </ConfirmDialog>
      ) : null}
      {dialog}
    </div>
  );
}
