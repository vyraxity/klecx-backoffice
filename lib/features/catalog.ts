/**
 * Metadata for Klecx's runtime feature switches (Step 6.1; mirrors Klecx's
 * `lib/features/flags.ts` and `docs/feature-flags.md`).
 *
 * Pausing `ai` or `signups` is high-impact (guide A3, Step 6.1): it requires a
 * fresh authenticator code (step-up) and typing `"pause ai"` / `"pause signups"`.
 */

export type FeatureSwitchMeta = {
  key: string;
  label: string;
  /** Short plain description of what this switch controls. */
  description: string;
  /** Plain description shown in the Pause confirmation dialog. */
  pauseEffect: string;
  /** Plain description shown in the Resume confirmation dialog. */
  resumeEffect: string;
  /** Highlighted separately as the emergency kill switch. */
  isKillSwitch: boolean;
  /** Pausing requires step-up (fresh TOTP) and typing `pauseConfirmPhrase`. */
  highImpactPause: boolean;
  pauseConfirmPhrase?: string;
};

export const FEATURE_SWITCH_CATALOG: readonly FeatureSwitchMeta[] = [
  {
    key: "ai",
    label: "AI (Kill switch)",
    description:
      "Every new AI call: answers, regenerations, Asks, the question queue, reviews, voice input, uncached natural-voice read-aloud and voice previews.",
    pauseEffect:
      "Stops all new AI calls across Klecx within 10 seconds and shows users the AI paused banner within a minute. In-flight answers finish; reading, comments, downloads, cached read-aloud audio and settings keep working. Requires a fresh authenticator code.",
    resumeEffect:
      "Allows new AI calls immediately on Klecx and clears the AI paused banner for users within a minute.",
    isKillSwitch: true,
    highImpactPause: true,
    pauseConfirmPhrase: "pause ai",
  },
  {
    key: "signups",
    label: "Sign-ups",
    description:
      "New accounts via email and Google/GitHub. Existing accounts can still sign in.",
    pauseEffect:
      "Blocks all new account registrations (email and OAuth) within 10 seconds. Existing accounts can still sign in normally. Requires a fresh authenticator code.",
    resumeEffect: "Allows new users to create accounts again within 10 seconds.",
    isKillSwitch: false,
    highImpactPause: true,
    pauseConfirmPhrase: "pause signups",
  },
  {
    key: "webSearch",
    label: "Web search",
    description:
      "The web-search tool in AI answers. Answers continue without searching or charging the search surcharge.",
    pauseEffect:
      "Disables web search for new AI answers within 10 seconds. Answers are still generated without live web sources.",
    resumeEffect:
      "Re-enables the web-search tool for AI answers within 10 seconds.",
    isKillSwitch: false,
    highImpactPause: false,
  },
  {
    key: "voiceInput",
    label: "Voice input",
    description: "Voice transcription in the composer. Typing keeps working.",
    pauseEffect:
      "Greys out the composer microphone and refuses new voice transcriptions within 10 seconds. Typing keeps working.",
    resumeEffect:
      "Re-enables voice input transcription in the composer within 10 seconds.",
    isKillSwitch: false,
    highImpactPause: false,
  },
  {
    key: "naturalVoices",
    label: "Natural voices",
    description:
      "Natural voices for new read-aloud audio. Cached clips and browser voices keep working.",
    pauseEffect:
      "Stops new natural-voice audio generation within 10 seconds. Users fall back to browser voices; already-cached audio still plays.",
    resumeEffect:
      "Re-enables natural-voice generation for read-aloud within 10 seconds.",
    isKillSwitch: false,
    highImpactPause: false,
  },
  {
    key: "documentReview",
    label: "Document review",
    description:
      '"Ask Klecx to review" on responses and documents. Existing review comments and quick fixes keep working.',
    pauseEffect:
      "Greys out the Review button and refuses new document reviews within 10 seconds. Existing comments and fixes still work.",
    resumeEffect:
      "Re-enables document review requests within 10 seconds.",
    isKillSwitch: false,
    highImpactPause: false,
  },
  {
    key: "collaboration",
    label: "Collaboration",
    description:
      "New workspace/project invitations, resends and new share links. Existing members and links keep working.",
    pauseEffect:
      "Blocks new invitations, invitation resends and new share links within 10 seconds. Existing members, pending invitations and share links keep working.",
    resumeEffect:
      "Re-enables creating invitations and share links within 10 seconds.",
    isKillSwitch: false,
    highImpactPause: false,
  },
  {
    key: "checkout",
    label: "Checkout & upgrades",
    description:
      "New paid purchases and plan upgrades. Webhooks, renewals, cancel, resume and the billing portal keep working.",
    pauseEffect:
      "Blocks new checkouts and plan upgrades within 10 seconds. Active subscriptions, renewals, webhooks, cancel/resume and the payment portal keep working.",
    resumeEffect:
      "Re-enables new checkouts and plan upgrades within 10 seconds.",
    isKillSwitch: false,
    highImpactPause: false,
  },
];

export const FEATURE_SWITCH_KEYS = FEATURE_SWITCH_CATALOG.map((f) => f.key);

const BY_KEY = new Map<string, FeatureSwitchMeta>(
  FEATURE_SWITCH_CATALOG.map((f) => [f.key, f])
);

export function isKnownFeatureSwitch(key: string): boolean {
  return BY_KEY.has(key);
}

/**
 * Metadata for a switch key. Falls back gracefully if Klecx introduces a new
 * key before the backoffice catalog is updated.
 */
export function featureSwitchMeta(key: string): FeatureSwitchMeta {
  const found = BY_KEY.get(key);
  if (found) return found;
  return {
    key,
    label: key,
    description: "Runtime feature switch served by Klecx.",
    pauseEffect: `Pauses "${key}" across Klecx within 10 seconds.`,
    resumeEffect: `Resumes "${key}" across Klecx within 10 seconds.`,
    isKillSwitch: false,
    highImpactPause: false,
  };
}

/** Guide A3 / Step 6.1: pausing `ai` or `signups` requires step-up and typed confirmation. */
export function isHighImpactPause(key: string): boolean {
  return BY_KEY.get(key)?.highImpactPause === true;
}

export function pauseConfirmPhraseFor(key: string): string | undefined {
  return BY_KEY.get(key)?.pauseConfirmPhrase;
}
