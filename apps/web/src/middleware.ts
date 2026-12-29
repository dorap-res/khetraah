import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionCookieValue } from "@/lib/session";

const FARMER_PATHS = ["/home", "/work", "/finance", "/privacy"];

function isOpsPath(pathname: string): boolean {
  return pathname === "/ops" || pathname.startsWith("/ops/");
}

function isFarmerPath(pathname: string): boolean {
  return FARMER_PATHS.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function buildRedirectUrl(
  request: NextRequest,
  pathname: string,
  params?: Record<string, string>,
): URL {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }
  }
  return url;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const cookieValue = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionCookieValue(cookieValue);

  if (isOpsPath(pathname)) {
    if (!session) {
      return NextResponse.redirect(
        buildRedirectUrl(request, "/start", {
          reason: "auth_required",
          next: pathname,
        }),
      );
    }
    if (session.role !== "OPS") {
      return NextResponse.redirect(
        buildRedirectUrl(request, "/start", {
          reason: "ops_required",
        }),
      );
    }
    return NextResponse.next();
  }

  if (isFarmerPath(pathname)) {
    if (!session) {
      return NextResponse.redirect(
        buildRedirectUrl(request, "/start", {
          reason: "auth_required",
          next: pathname,
        }),
      );
    }
    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/home/:path*",
    "/work/:path*",
    "/finance/:path*",
    "/privacy/:path*",
    "/ops/:path*",
  ],
};
