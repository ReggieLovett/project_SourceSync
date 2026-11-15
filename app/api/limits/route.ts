import { checkGroqLimits } from "../../../lib/groq";
import { errorResponse } from "../../../lib/http";
import { readLimits } from "../../../lib/limits";

// Live readings change with every Groq and Pinecone call.
export const dynamic = "force-dynamic";

/** → LimitsResponse. Reads Pinecone's stats; never calls Groq. */
export async function GET(request: Request): Promise<Response> {
  try {
    return Response.json(await readLimits(request.signal));
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * Asks Groq for a fresh reading with a one-token request per configured model (it
 * counts against the limits), then → LimitsResponse.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    await checkGroqLimits(request.signal);
    return Response.json(await readLimits(request.signal));
  } catch (error) {
    return errorResponse(error);
  }
}
