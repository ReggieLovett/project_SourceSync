// The anonymous ID that keeps each browser's History separate on a public deployment.
// proxy.ts sets it as a cookie; the History routes read it. No account, no tracking:
// it only names the folder a browser's saved items live in.

export const VISITOR_COOKIE = "source_sync_visitor";

const VISITOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isVisitorId(value: string | null | undefined): value is string {
  return typeof value === "string" && VISITOR_ID.test(value);
}

/** The visitor ID from a Cookie header, if it holds a valid one. */
export function visitorFromCookies(header: string | null | undefined): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== VISITOR_COOKIE) continue;
    const value = part.slice(separator + 1).trim();
    return isVisitorId(value) ? value : undefined;
  }
  return undefined;
}
