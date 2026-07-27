import { google } from "@ai-sdk/google";
import { generateObject } from "ai";
import type { z } from "zod";
import { MODEL, RETRY_BACKOFF_BASE_MS } from "../constants";
import {
  SYSTEM_PROMPT,
  itemAnalysisSchema,
  productQuerySchema,
  recommendSchema,
  steerSchema,
} from "../prompts";

/**
 * generateObject wrappers plus the Z6 failure taxonomy. Everything the
 * orchestration actions know about the model provider is behind this module.
 */

export type FailureKind = {
  transient: boolean;
  reason: "fetch" | "ai" | "internal";
};

/**
 * Z6: sort an error into retry-worthy (timeout, 429, 5xx) vs permanent
 * (unsafe/unfetchable URL, 4xx, everything unrecognized). The reason string
 * is what the client eventually sees on a failed item.
 */
export function failureKindOf(error: unknown): FailureKind {
  if (error instanceof Error && error.name === "UnsafeUrlError") {
    return { transient: false, reason: "fetch" };
  }
  if (error instanceof Error && error.name === "PageFetchError") {
    const transient = (error as unknown as { transient: boolean }).transient;
    return { transient, reason: "fetch" };
  }
  if (error instanceof Error) {
    const status =
      (error as unknown as { statusCode?: number }).statusCode ??
      (error as unknown as { status?: number }).status;
    if (status === 429 || (status !== undefined && status >= 500)) {
      return { transient: true, reason: "ai" };
    }
    if (status !== undefined && status >= 400) {
      return { transient: false, reason: "ai" };
    }
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return { transient: true, reason: "ai" };
    }
  }
  // Unknown failures don't retry — looping on a bug helps nobody.
  return { transient: false, reason: "internal" };
}

/** Z6: retry N is scheduled this many ms out (linear backoff). */
export function backoffMs(attempt: number): number {
  return attempt * RETRY_BACKOFF_BASE_MS;
}

export async function classifyText(
  prompt: string,
): Promise<z.infer<typeof itemAnalysisSchema>> {
  const { object } = await generateObject({
    model: google(MODEL),
    system: SYSTEM_PROMPT,
    schema: itemAnalysisSchema,
    prompt,
  });
  return object;
}

export async function classifyImage(
  text: string,
  imageUrl: string,
): Promise<z.infer<typeof itemAnalysisSchema>> {
  const { object } = await generateObject({
    model: google(MODEL),
    system: SYSTEM_PROMPT,
    schema: itemAnalysisSchema,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text },
          { type: "image", image: new URL(imageUrl) },
        ],
      },
    ],
  });
  return object;
}

export async function recommendItemNumbers(prompt: string): Promise<number[]> {
  const { object } = await generateObject({
    model: google(MODEL),
    schema: recommendSchema,
    prompt,
  });
  return object.itemNumbers;
}

export async function productQueryFromText(prompt: string): Promise<string> {
  const { object } = await generateObject({
    model: google(MODEL),
    schema: productQuerySchema,
    prompt,
  });
  return object.query.trim();
}

export async function productQueryFromImage(
  text: string,
  imageUrl: string,
): Promise<string> {
  const { object } = await generateObject({
    model: google(MODEL),
    schema: productQuerySchema,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text },
          { type: "image", image: new URL(imageUrl) },
        ],
      },
    ],
  });
  return object.query.trim();
}

export async function steerIntentsForPrompt(
  prompt: string,
): Promise<z.infer<typeof steerSchema>["intents"]> {
  const { object } = await generateObject({
    model: google(MODEL),
    schema: steerSchema,
    prompt,
  });
  return object.intents;
}
