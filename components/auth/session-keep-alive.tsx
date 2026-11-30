"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { keepAliveAction } from "@/app/(console)/actions";
import { SESSION_REFRESH_SECONDS } from "@/lib/auth/policy";

/**
 * Renews the session while the admin is using the page (keyboard, pointer,
 * scrolling), at most once per refresh interval. Without activity the session
 * ends after 30 minutes; once it has ended, the page goes to sign-in.
 */
export function SessionKeepAlive() {
  const router = useRouter();
  const last = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    // The page load itself renewed the session.
    last.current = Date.now();
    const onActivity = () => {
      if (busy.current || Date.now() - last.current < SESSION_REFRESH_SECONDS * 1000) return;
      busy.current = true;
      last.current = Date.now();
      keepAliveAction()
        .then((r) => {
          if (!r.signedIn) router.replace("/sign-in?reason=expired");
        })
        .catch(() => undefined)
        .finally(() => {
          busy.current = false;
        });
    };
    const events = ["keydown", "pointerdown", "scroll", "visibilitychange"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, onActivity));
  }, [router]);

  return null;
}
