/**
 * Canonical Operations URLs (Step 6.1), so cost and provider alert screens
 * (Steps 3.3, 3.5, 6.3) link to the same path.
 */

export const FEATURE_SWITCHES_PATH = "/operations/features";
export const SPEECH_CACHE_PATH = "/operations/speech-cache";

/** Returns `/operations/features`, optionally filtered to one switch's history. */
export function featureSwitchesPath(switchKey?: string): string {
  if (!switchKey) return FEATURE_SWITCHES_PATH;
  return `${FEATURE_SWITCHES_PATH}?switch=${encodeURIComponent(switchKey)}`;
}

