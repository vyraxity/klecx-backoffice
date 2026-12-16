/** Session and password rules for staff (guide A3). Shared by the server and the forms. */

/** A session ends 8 hours after sign-in, whatever happens. */
export const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;
/** …or after 30 minutes without a request. */
export const SESSION_IDLE_SECONDS = 30 * 60;
/** How often an active session's idle deadline is pushed back. */
export const SESSION_REFRESH_SECONDS = 5 * 60;

/** High-impact actions need a two-factor code entered within the last 5 minutes ("step-up", guide A3). */
export const STEP_UP_WINDOW_SECONDS = 5 * 60;

/**
 * "Remember this device" at the two-factor step skips the code on that device for
 * 7 days from when the code was entered (owner, 2026-12-16); never extended by use.
 * The password is always asked, and step-up still needs a fresh code.
 */
export const REMEMBER_DEVICE_SECONDS = 7 * 24 * 60 * 60;

/** Invitation links last 48 hours. */
export const INVITATION_TTL_HOURS = 48;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/** The message for every refused sign-in, whatever the reason (no account enumeration). */
export const GENERIC_SIGN_IN_ERROR = "Email or password is wrong.";
