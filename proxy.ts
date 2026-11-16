import { NextResponse, type NextRequest } from "next/server";
import { historyPerVisitor, sitePassword } from "./lib/config";
import { siteAccess } from "./lib/site-auth";
import { isVisitorId, VISITOR_COOKIE } from "./lib/visitor";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * Asks for SITE_PASSWORD on every page and API route when one is set (browsers show
 * their own sign-in box; any username works). Without one the site is public, and each
 * browser gets an anonymous ID so its History stays its own.
 */
export function proxy(request: NextRequest) {
  if (siteAccess(request.headers.get("authorization"), sitePassword()) === "challenge") {
    return new NextResponse("Source Sync is password protected.", {
      status: 401,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "www-authenticate": 'Basic realm="Source Sync", charset="UTF-8"',
      },
    });
  }
  if (!historyPerVisitor() || isVisitorId(request.cookies.get(VISITOR_COOKIE)?.value)) {
    return NextResponse.next();
  }

  const visitor = crypto.randomUUID();
  // Pass the new ID to this request too, so even a first API call has one.
  request.cookies.set(VISITOR_COOKIE, visitor);
  const headers = new Headers(request.headers);
  headers.set("cookie", request.cookies.toString());
  const response = NextResponse.next({ request: { headers } });
  response.cookies.set({
    name: VISITOR_COOKIE,
    value: visitor,
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/",
    maxAge: ONE_YEAR_SECONDS,
  });
  return response;
}

export const config = {
  // Everything except build assets and the favicon.
  matcher: ["/((?!_next/static|_next/image|icon.svg).*)"],
};
