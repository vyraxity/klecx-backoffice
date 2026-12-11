"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute("aria-hidden")
  );
}

/**
 * Keyboard behaviour of a modal (dialog, drawer): while `open`, focus moves
 * into `ref` (its `[data-autofocus]` element, else its first text field, else
 * its first focusable element),
 * Tab and Shift+Tab stay inside it, Escape calls `onEscape` wherever focus
 * is, and when it closes focus returns to what had it before (the button that
 * opened it).
 */
export function useModalFocus(
  open: boolean,
  ref: RefObject<HTMLElement | null>,
  onEscape: () => void
) {
  const onEscapeRef = useRef(onEscape);
  useEffect(() => {
    onEscapeRef.current = onEscape;
  });

  useEffect(() => {
    if (!open) return;
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const container = ref.current;
    if (container) {
      const first =
        container.querySelector<HTMLElement>("[data-autofocus]") ??
        container.querySelector<HTMLElement>(
          "textarea:not([disabled]), input:not([disabled]):not([type=hidden])"
        ) ??
        focusables(container)[0] ??
        container;
      first.focus();
    }

    function onKeyDown(e: KeyboardEvent) {
      // Another modal opened above this one (e.g. the step-up code dialog):
      // leave its keys to it.
      const active = document.activeElement;
      const otherModal = active?.closest('[aria-modal="true"]');
      if (otherModal && ref.current && !ref.current.contains(otherModal))
        return;
      if (e.key === "Escape") {
        e.preventDefault();
        onEscapeRef.current();
        return;
      }
      if (e.key !== "Tab" || !ref.current) return;
      const items = focusables(ref.current);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && (active === first || !ref.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (
        !e.shiftKey &&
        (active === last || !ref.current.contains(active))
      ) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previous && previous.isConnected) previous.focus();
    };
  }, [open, ref]);
}
