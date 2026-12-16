/**
 * Metadata for Klecx's runtime feature switches (Step 6.1; mirrors Klecx's
 * `lib/features/flags.ts` and `docs/feature-flags.md`).
 *
 * Pausing `ai` or `signups` is high-impact (guide A3, Step 6.1): it requires a
 * fresh authenticator code (step-up) and typing `"pause ai"` / `"pause signups"`.
 *
 * `imageGeneration` (2026-12-16) is **off by default** in Klecx: an admin turns it on
 * (`enabled: true`) and off again. Turning it on is the high-impact direction (Creem's
 * image requirements), so it needs step-up and typing `"turn on images"`.
 */

export type FeatureSwitchMeta = {
  key: string;
  label: string;
  /** Short plain description of what this switch controls. */
  description: string;
  /** Plain description shown in the Pause (or, off by default: Turn off) confirmation dialog. */
  pauseEffect: string;
  /** Plain description shown in the Resume (or, off by default: Turn on) confirmation dialog. */
  resumeEffect: string;
  /** Off until an admin turns it on (Klecx's `defaultEnabled: false`): buttons say Turn on / Turn off. */
  defaultOff?: boolean;
  /** Turning it on requires step-up (fresh TOTP) and typing `turnOnConfirmPhrase`. */
  highImpactTurnOn?: boolean;
  turnOnConfirmPhrase?: string;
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
  {
    key: "imageGeneration",
    label: "Image generation",
    description:
      "Creating and regenerating images (Lite and up). Off by default since the text-only launch: turn it on only once Creem has approved the store with its image requirements (Customer Credits and the Moderation API).",
    pauseEffect:
      "Turns image generation off within 10 seconds: the image mode, image starters and image plan lines disappear, and new image requests are refused. Existing images stay. Pricing and help pages show the text-only wording again.",
    resumeEffect:
      "Turns image generation on within 10 seconds for every paid plan that includes images: the composer's image mode, image starters, pricing lines and help text appear. Only do this once Creem has approved image generation for the store. Requires a fresh authenticator code.",
    isKillSwitch: false,
    highImpactPause: false,
    defaultOff: true,
    highImpactTurnOn: true,
    turnOnConfirmPhrase: "turn on images",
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

/** Image generation: turning it on requires step-up and typed confirmation. */
export function isHighImpactTurnOn(key: string): boolean {
  return BY_KEY.get(key)?.highImpactTurnOn === true;
}

export function turnOnConfirmPhraseFor(key: string): string | undefined {
  return BY_KEY.get(key)?.turnOnConfirmPhrase;
}

/** Whether the switch is off until an admin turns it on (catalog, else Klecx's answer). */
export function isDefaultOff(key: string, defaultEnabled?: boolean): boolean {
  return BY_KEY.get(key)?.defaultOff === true || defaultEnabled === false;
}
