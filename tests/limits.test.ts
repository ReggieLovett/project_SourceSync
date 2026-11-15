import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { GET } from "../app/api/limits/route";
import { AppError } from "../lib/errors";
import { clearGroqReadings, groqReadings, parseGroqDuration, readingFromHeaders, recordGroqReading } from "../lib/groq-limits";
import { pineconeStarterPlan, readLimits } from "../lib/limits";
import { pineconeUsage, type PineconeStats } from "../lib/pinecone";
import type { LimitsResponse } from "../lib/types";

const ENV_KEYS = ["PINECONE_API_KEY", "PINECONE_INDEX", "GROQ_API_KEY", "GROQ_MODEL", "GROQ_CHAT_MODEL", "GROQ_CHECKER_MODEL", "VERCEL", "NEXT_PUBLIC_VERCEL_ENV"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

function env(values: Partial<Record<(typeof ENV_KEYS)[number], string>>) {
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, values);
}

beforeEach(() => clearGroqReadings());
afterEach(() => {
  clearGroqReadings();
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

const T0 = Date.UTC(2026, 10, 15, 12, 0, 0);

function groqHeaders(values: Record<string, string>) {
  return new Headers(values);
}

const LIVE = {
  "x-ratelimit-limit-requests": "1000",
  "x-ratelimit-remaining-requests": "997",
  "x-ratelimit-reset-requests": "4m19.2s",
  "x-ratelimit-limit-tokens": "8000",
  "x-ratelimit-remaining-tokens": "5120",
  "x-ratelimit-reset-tokens": "21.6s",
};

function fakeStats(overrides: Partial<PineconeStats> = {}): PineconeStats {
  return {
    listIndexes: async () => ({ indexes: [{ name: "source-sync" }, { name: "other" }] }),
    describeIndexStats: async () => ({
      namespaces: { uploaded_documents: { recordCount: 812 }, hf_test_contexts: { recordCount: 24 }, scratch: { recordCount: 3 } },
      totalRecordCount: 839,
    }),
    ...overrides,
  };
}

describe("Groq rate-limit readings", () => {
  it("reads Groq's duration strings", () => {
    assert.equal(parseGroqDuration("1m26.4s"), 86_400);
    assert.equal(parseGroqDuration("547ms"), 547);
    assert.equal(parseGroqDuration("7.66s"), 7_660);
    assert.equal(parseGroqDuration("2h3m4.5s"), 7_384_500);
    for (const bad of [null, "", "soon", "12", "5s later", "m5s"]) assert.equal(parseGroqDuration(bad), null, String(bad));
  });

  it("turns the headers into the requests-per-day and tokens-per-minute windows", () => {
    const reading = readingFromHeaders("openai/gpt-oss-120b", groqHeaders(LIVE), T0);
    assert.deepEqual(reading, {
      model: "openai/gpt-oss-120b",
      observedAt: new Date(T0).toISOString(),
      requestsPerDay: { limit: 1000, remaining: 997, resetsAt: new Date(T0 + 259_200).toISOString() },
      tokensPerMinute: { limit: 8000, remaining: 5120, resetsAt: new Date(T0 + 21_600).toISOString() },
    });
  });

  it("ignores missing or malformed headers, and clamps what's left to the limit", () => {
    assert.equal(readingFromHeaders("m", groqHeaders({}), T0), null);
    assert.equal(readingFromHeaders("m", groqHeaders({ "x-ratelimit-limit-tokens": "abc", "x-ratelimit-remaining-tokens": "1" }), T0), null);
    const partial = readingFromHeaders("m", groqHeaders({ "x-ratelimit-limit-tokens": "8000", "x-ratelimit-remaining-tokens": "-5" }), T0);
    assert.equal(partial?.requestsPerDay, null);
    assert.deepEqual(partial?.tokensPerMinute, { limit: 8000, remaining: 0, resetsAt: null });
  });

  it("keeps the latest reading per model", () => {
    recordGroqReading("a", groqHeaders(LIVE), T0);
    recordGroqReading("a", groqHeaders({ ...LIVE, "x-ratelimit-remaining-requests": "990" }), T0 + 1_000);
    recordGroqReading("b", groqHeaders({}), T0);
    recordGroqReading("b", undefined, T0);
    const readings = groqReadings();
    assert.equal(readings.length, 1);
    assert.equal(readings[0].requestsPerDay?.remaining, 990);
  });
});

describe("Pinecone usage and limits", () => {
  it("counts indexes and labelled records per namespace, largest first", async () => {
    const usage = await pineconeUsage(fakeStats(), "source-sync", {
      uploaded_documents: "document chunks",
      hf_test_contexts: "Hugging Face context chunks",
    });
    assert.deepEqual(usage, {
      indexesInProject: 2,
      namespaces: [
        { name: "uploaded_documents", label: "document chunks", records: 812 },
        { name: "hf_test_contexts", label: "Hugging Face context chunks", records: 24 },
        { name: "scratch", label: 'records in "scratch"', records: 3 },
      ],
      totalRecords: 839,
    });
  });

  it("reports an empty index as nothing stored", async () => {
    const usage = await pineconeUsage(fakeStats({ describeIndexStats: async () => ({}) }), "source-sync", {});
    assert.deepEqual(usage, { indexesInProject: 2, namespaces: [], totalRecords: 0 });
  });

  it("explains a 429 as a free-plan limit, and keeps other unmapped errors generic", async () => {
    const limited = Object.assign(new Error("Request failed. You've reached your read unit limit for the current month. Status: 429. Body: {}"), { name: "PineconeUnmappedHttpError" });
    await assert.rejects(pineconeUsage(fakeStats({ describeIndexStats: async () => { throw limited; } }), "source-sync", {}), (error: unknown) =>
      error instanceof AppError && error.status === 429 && error.code === "VECTOR_QUOTA_EXCEEDED" && /free-plan limit/.test(error.message));
    const odd = Object.assign(new Error("Status: 418. Body: teapot"), { name: "PineconeUnmappedHttpError" });
    const originalError = console.error;
    console.error = () => {};
    try {
      await assert.rejects(pineconeUsage(fakeStats({ listIndexes: async () => { throw odd; } }), "source-sync", {}), (error: unknown) =>
        error instanceof AppError && error.code === "VECTOR_STORE_ERROR");
    } finally {
      console.error = originalError;
    }
  });

  it("shows the raised embedding allowance only from November 4 through December 31, 2026", () => {
    assert.equal(pineconeStarterPlan(Date.UTC(2026, 10, 3)).embeddingTokensPerMonth, 5_000_000);
    const boosted = pineconeStarterPlan(Date.UTC(2026, 11, 31, 23));
    assert.equal(boosted.embeddingTokensPerMonth, 10_000_000);
    assert.match(boosted.embeddingTokensNote ?? "", /December 31, 2026/);
    const after = pineconeStarterPlan(Date.UTC(2027, 0, 1));
    assert.equal(after.embeddingTokensPerMonth, 5_000_000);
    assert.equal(after.embeddingTokensNote, null);
  });
});

describe("limits report", () => {
  it("on a local install: Groq's published limits and readings, Pinecone not connected", async () => {
    env({ GROQ_API_KEY: "test-key" });
    recordGroqReading("openai/gpt-oss-120b", groqHeaders(LIVE), T0);
    recordGroqReading("some/other-model", groqHeaders(LIVE), T0);
    const limits = await readLimits(undefined, { now: () => T0 });
    assert.equal(limits.groq.configured, true);
    assert.deepEqual(limits.groq.models, ["openai/gpt-oss-120b"]);
    assert.deepEqual(limits.groq.readings.map((reading) => reading.model), ["openai/gpt-oss-120b"]);
    assert.deepEqual(limits.groq.published["openai/gpt-oss-120b"], { requestsPerMinute: 30, requestsPerDay: 1000, tokensPerMinute: 8000, tokensPerDay: 200000 });
    assert.equal(limits.pinecone.connected, false);
    assert.equal(limits.pinecone.usage, null);
    assert.equal(limits.pinecone.error, null);
    assert.equal(limits.pinecone.plan.namespacesPerIndex, 100);
  });

  it("lists both Groq models when chat and checker differ, with published limits only for known ones", async () => {
    env({ GROQ_API_KEY: "test-key", GROQ_CHECKER_MODEL: "qwen/qwen3-32b" });
    const limits = await readLimits(undefined, { now: () => T0 });
    assert.deepEqual(limits.groq.models, ["openai/gpt-oss-120b", "qwen/qwen3-32b"]);
    assert.deepEqual(Object.keys(limits.groq.published), ["openai/gpt-oss-120b"]);
  });

  it("with Pinecone: reads usage from the configured index and labels its namespaces", async () => {
    env({ GROQ_API_KEY: "test-key", PINECONE_API_KEY: "pc-test", PINECONE_INDEX: "demo-index" });
    let opened: string[] = [];
    const limits = await readLimits(undefined, {
      now: () => T0,
      stats: (apiKey, index) => {
        opened = [apiKey, index];
        return fakeStats();
      },
    });
    assert.deepEqual(opened, ["pc-test", "demo-index"]);
    assert.equal(limits.pinecone.connected, true);
    assert.equal(limits.pinecone.index, "demo-index");
    assert.deepEqual(limits.pinecone.usage?.namespaces.map((item) => item.label), [
      "document chunks", "Hugging Face context chunks", 'records in "scratch"',
    ]);
  });

  it("reports a Pinecone failure in the response instead of failing it", async () => {
    env({ GROQ_API_KEY: "test-key", PINECONE_API_KEY: "pc-bad" });
    const denied = Object.assign(new Error("unauthorized"), { name: "PineconeAuthorizationError" });
    const limits = await readLimits(undefined, { now: () => T0, stats: () => fakeStats({ listIndexes: async () => { throw denied; } }) });
    assert.equal(limits.pinecone.connected, true);
    assert.equal(limits.pinecone.usage, null);
    assert.equal(limits.pinecone.error?.code, "VECTOR_ACCESS_DENIED");

    env({ GROQ_API_KEY: "test-key", VERCEL: "1" });
    const hosted = await readLimits(undefined, { now: () => T0 });
    assert.equal(hosted.pinecone.connected, false);
    assert.equal(hosted.pinecone.error?.code, "VECTOR_STORE_NOT_CONFIGURED");
  });

  it("serves the report from GET /api/limits without calling Groq", async () => {
    env({});
    const response = await GET(new Request("http://localhost/api/limits"));
    assert.equal(response.status, 200);
    const body = (await response.json()) as LimitsResponse;
    assert.equal(body.groq.configured, false);
    assert.deepEqual(body.groq.readings, []);
    assert.equal(body.publishedAsOf, "2026-11-15");
  });
});
