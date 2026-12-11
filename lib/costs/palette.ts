/**
 * Single categorical chart palette shared across all backoffice charts
 * (guide A6 & Step 3.3). Colors resolve via CSS variables in `app/globals.css`
 * so light and dark themes stay legible and cohesive.
 */

export const CHART_PALETTE = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--chart-8)",
] as const;

export const CHART_REFERENCE_COLOR = "var(--chart-reference)";

const FIXED_SERIES_SLOTS: Readonly<Record<string, number>> = {
  // Call kinds
  TEXT: 0,
  ANNOTATION_REPLY: 1,
  IMAGE: 2,
  DOCUMENT_REVIEW: 3,
  SPEECH: 4,
  TRANSCRIPTION: 5,
  QUESTION_BATCH: 6,
  TITLE: 7,
  // Models
  "text-standard": 0,
  "text-economy": 1,
  "image-standard": 2,
  "speech-natural": 4,
  "audio-transcribe": 5,
  // Plans
  PRO: 0,
  STANDARD: 1,
  LITE: 2,
  FREE: 4,
};

/** Returns a deterministic categorical palette color for a series key. */
export function colorForSeriesKey(key: string, fallbackIndex = 0): string {
  const fixed = FIXED_SERIES_SLOTS[key];
  if (fixed !== undefined) return CHART_PALETTE[fixed % CHART_PALETTE.length]!;
  return CHART_PALETTE[Math.abs(fallbackIndex) % CHART_PALETTE.length]!;
}
