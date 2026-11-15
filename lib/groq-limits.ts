// Groq's rate limits as it reports them: every completion (and every 429) carries
// x-ratelimit-* headers for the model's requests-per-day and tokens-per-minute windows.
// Both windows refill continuously; the reset header says when the window is full again.
import type { GroqLimitBucket, GroqLimitReading } from "./types";

const UNIT_MS: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1_000, ms: 1 };

/** Groq's durations ("1m26.4s", "547ms", "2h3m4.5s") in milliseconds; null if unreadable. */
export function parseGroqDuration(value: string | null | undefined): number | null {
  const text = value?.trim();
  if (!text) return null;
  let total = 0;
  let consumed = 0;
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) {
    if (match.index !== consumed) return null;
    total += Number(match[1]) * UNIT_MS[match[2]];
    consumed += match[0].length;
  }
  return consumed === text.length ? Math.round(total) : null;
}

type HeaderSource = { get(name: string): string | null };

function bucket(headers: HeaderSource, kind: "requests" | "tokens", observedAt: number): GroqLimitBucket | null {
  const rawLimit = headers.get(`x-ratelimit-limit-${kind}`);
  const rawRemaining = headers.get(`x-ratelimit-remaining-${kind}`);
  if (rawLimit === null || rawRemaining === null) return null;
  const limit = Number(rawLimit);
  const remaining = Number(rawRemaining);
  if (!Number.isFinite(limit) || limit <= 0 || !Number.isFinite(remaining)) return null;
  const resetMs = parseGroqDuration(headers.get(`x-ratelimit-reset-${kind}`));
  return {
    limit,
    remaining: Math.min(Math.max(remaining, 0), limit),
    resetsAt: resetMs === null ? null : new Date(observedAt + resetMs).toISOString(),
  };
}

export function readingFromHeaders(model: string, headers: HeaderSource, now = Date.now()): GroqLimitReading | null {
  const requestsPerDay = bucket(headers, "requests", now);
  const tokensPerMinute = bucket(headers, "tokens", now);
  if (!requestsPerDay && !tokensPerMinute) return null;
  return { model, observedAt: new Date(now).toISOString(), requestsPerDay, tokensPerMinute };
}

// On globalThis so every route in this server process shares one copy (route bundles
// can each load their own copy of a module) and dev reloads keep it.
const store = globalThis as typeof globalThis & { __sourceSyncGroqReadings?: Map<string, GroqLimitReading> };
const readings = (store.__sourceSyncGroqReadings ??= new Map());

/** Remember the latest reading for `model`, if the headers carry one. */
export function recordGroqReading(model: string, headers: HeaderSource | null | undefined, now = Date.now()): void {
  const reading = headers ? readingFromHeaders(model, headers, now) : null;
  if (reading) readings.set(model, reading);
}

/** The latest reading per model since this server started (each Vercel instance keeps its own). */
export function groqReadings(): GroqLimitReading[] {
  return [...readings.values()];
}

export function clearGroqReadings(): void {
  readings.clear();
}
