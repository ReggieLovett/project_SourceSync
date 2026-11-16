// Optional site-wide password (HTTP Basic auth, checked in proxy.ts).
import { createHash, timingSafeEqual } from "node:crypto";

export type SiteAccess = "open" | "allowed" | "challenge";

/**
 * Decide one request. Without SITE_PASSWORD the site is public (locally and on Vercel,
 * e.g. for a portfolio); with one, every page and API route asks for it.
 */
export function siteAccess(authorization: string | null, password: string | undefined): SiteAccess {
  if (!password) return "open";
  return passwordMatches(authorization, password) ? "allowed" : "challenge";
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Any username works; only the password after the first ":" is checked, in constant time. */
export function passwordMatches(authorization: string | null, password: string): boolean {
  const match = /^Basic\s+([A-Za-z0-9+/]+={0,2})\s*$/i.exec(authorization ?? "");
  if (!match) return false;
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const separator = decoded.indexOf(":");
  if (separator < 0) return false;
  // Hashing first makes both sides the same length, as timingSafeEqual requires.
  return timingSafeEqual(digest(decoded.slice(separator + 1)), digest(password));
}
