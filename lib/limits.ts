// What the Limits view shows: Groq's live rate-limit readings beside its published
// free-plan limits, and Pinecone's Starter allowances beside what Source Sync has
// stored there.
import { collectionNames, groqSettings, vectorStoreSettings } from "./config";
import { AppError } from "./errors";
import { groqReadings } from "./groq-limits";
import { PINECONE_EMBED_MODEL, pineconeStats, pineconeUsage, type PineconeStats } from "./pinecone";
import type { GroqPublishedLimits, LimitsResponse, PineconePlanLimits } from "./types";

/** When the published limits below were last checked against Groq's and Pinecone's pages. */
export const PUBLISHED_AS_OF = "2026-11-15";

/** Free-plan limits from console.groq.com/docs/rate-limits; other models link to the Groq console. */
export const GROQ_PUBLISHED_LIMITS: Record<string, GroqPublishedLimits> = {
  "openai/gpt-oss-120b": { requestsPerMinute: 30, requestsPerDay: 1_000, tokensPerMinute: 8_000, tokensPerDay: 200_000 },
};

// Pinecone raised Starter embedding tokens to 10M per model per month from November 4
// through December 31, 2026 (docs.pinecone.io, database rate limits).
const EMBEDDING_BOOST = { from: Date.UTC(2026, 10, 4), until: Date.UTC(2027, 0, 1), tokens: 10_000_000 };

/** The Starter (free) plan, from pinecone.io/pricing and Pinecone's rate-limit docs. */
export function pineconeStarterPlan(now = Date.now()): PineconePlanLimits {
  const boosted = now >= EMBEDDING_BOOST.from && now < EMBEDDING_BOOST.until;
  return {
    plan: "Starter",
    storageGb: 2,
    readUnitsPerMonth: 1_000_000,
    writeUnitsPerMonth: 2_000_000,
    embeddingModel: PINECONE_EMBED_MODEL,
    embeddingTokensPerMonth: boosted ? EMBEDDING_BOOST.tokens : 5_000_000,
    embeddingTokensNote: boosted ? "Raised from 5,000,000 through December 31, 2026" : null,
    embeddingTokensPerMinute: { documents: 250_000, questions: 50_000 },
    indexes: 5,
    namespacesPerIndex: 100,
    region: "AWS us-east-1",
  };
}

export type LimitsDependencies = {
  stats?: (apiKey: string, indexName: string) => PineconeStats;
  now?: () => number;
};

/**
 * Never calls Groq (readings come from the app's own Groq calls; see checkGroqLimits).
 * A Pinecone problem is reported in the response rather than failing it, so the
 * Groq half still shows.
 */
export async function readLimits(signal?: AbortSignal, deps: LimitsDependencies = {}): Promise<LimitsResponse> {
  const now = deps.now?.() ?? Date.now();
  const groq = groqSettings();
  const models = [...new Set([groq.chatModel, groq.checkerModel])];

  const pinecone: LimitsResponse["pinecone"] = {
    connected: false,
    index: null,
    plan: pineconeStarterPlan(now),
    usage: null,
    error: null,
  };
  try {
    const settings = vectorStoreSettings();
    if (settings.backend === "pinecone") {
      pinecone.connected = true;
      pinecone.index = settings.index;
      const { documentsCollection, hfCollection } = collectionNames();
      pinecone.usage = await pineconeUsage(
        (deps.stats ?? pineconeStats)(settings.apiKey, settings.index),
        settings.index,
        { [documentsCollection]: "document chunks", [hfCollection]: "Hugging Face context chunks" },
        signal,
      );
    }
  } catch (error) {
    if (!(error instanceof AppError) || error.code === "REQUEST_CANCELLED") throw error;
    pinecone.error = { message: error.message, code: error.code };
  }

  return {
    checkedAt: new Date(now).toISOString(),
    publishedAsOf: PUBLISHED_AS_OF,
    groq: {
      configured: Boolean(groq.apiKey),
      models,
      readings: groqReadings().filter((reading) => models.includes(reading.model)),
      published: Object.fromEntries(models.flatMap((model) => (GROQ_PUBLISHED_LIMITS[model] ? [[model, GROQ_PUBLISHED_LIMITS[model]]] : []))),
    },
    pinecone,
  };
}
