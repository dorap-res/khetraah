import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { stripForbiddenUrlParams } from '@/lib/auth/deepLink';

/**
 * Shared auth & URL hygiene middleware.
 * Milestone 2 routes app/(partner)/ and app/(ops)/ reuse this same middleware
 * without modifying app/(farmer)/.
 *
 * Security invariant:
 * - Never allow private fields (phone, farmer_id, amount, otp, etc.) in URLs.
 * - Object authorization is ALWAYS enforced in the Rust backend (never UI-only).
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/_next/') || pathname.startsWith('/icons/') || pathname === '/sw.js') {
    return NextResponse.next();
  }

  const { cleanedUrl, removed } = stripForbiddenUrlParams(request.nextUrl);
  if (removed.length > 0) {
    const redirectResponse = NextResponse.redirect(cleanedUrl, { status: 302 });
    redirectResponse.headers.set('X-KhetRaah-Sanitized-Params', String(removed.length));
    redirectResponse.headers.set('Cache-Control', 'no-store');
    return redirectResponse;
  }

  const response = NextResponse.next();
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
