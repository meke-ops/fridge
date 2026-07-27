import { INTENT_LABEL_MAX_CHARS, MAX_INTENTS } from "../constants";

/**
 * The closed set of pressable-action kinds. This module is the canonical
 * definition — the schema and function validators mirror it, and anything the
 * model emits outside this set is dropped before it can reach the DB.
 */
export const INTENT_KINDS = [
  "open_url",
  "copy",
  "web_search",
  "open_maps",
  "call",
  "email",
  "message",
  "add_event",
] as const;

export type IntentKind = (typeof INTENT_KINDS)[number];

export type Intent = {
  kind: IntentKind;
  label: string;
  value: string;
};

const ALLOWED_KINDS: ReadonlySet<string> = new Set(INTENT_KINDS);

/** A payload must be plausible for its kind, or the intent is useless. */
function hasPlausiblePayload(intent: Intent): boolean {
  switch (intent.kind) {
    case "open_url":
      return /^https?:\/\//i.test(intent.value);
    case "email":
      return intent.value.includes("@");
    case "call":
    case "message":
      return /\d/.test(intent.value);
    default:
      return true;
  }
}

/**
 * Clean the model's proposed intents before they're persisted: drop unknown
 * kinds, trim/limit text, require a plausible payload per kind, dedupe on
 * (kind, value), and cap the count. A rejected intent is simply omitted —
 * it never fails the surrounding pipeline.
 */
export function sanitizeIntents(
  raw: { kind: string; label: string; value: string }[] | undefined,
): Intent[] {
  const seen = new Set<string>();
  const out: Intent[] = [];
  for (const candidate of raw ?? []) {
    if (!ALLOWED_KINDS.has(candidate.kind)) {
      continue;
    }
    const intent: Intent = {
      kind: candidate.kind as IntentKind,
      label: candidate.label.trim().slice(0, INTENT_LABEL_MAX_CHARS),
      value: candidate.value.trim(),
    };
    if (intent.label === "" || intent.value === "") {
      continue;
    }
    if (!hasPlausiblePayload(intent)) {
      continue;
    }
    const key = `${intent.kind}|${intent.value.toLowerCase()}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(intent);
    if (out.length >= MAX_INTENTS) {
      break;
    }
  }
  return out;
}
