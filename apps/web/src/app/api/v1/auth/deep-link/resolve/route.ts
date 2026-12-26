import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import type { DeepLinkResolveInput } from '@/lib/api/generated';
import { getSandboxState, resolveDeepLinkToken, SESSION_COOKIE_NAME } from '@/lib/sandbox/store';

export async function POST(request: Request) {
  const body = (await request.json()) as DeepLinkResolveInput;
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const isAuthenticated = Boolean(sessionToken && getSandboxState().sessions.has(sessionToken));

  const result = resolveDeepLinkToken(body.token, isAuthenticated);
  return NextResponse.json(result);
}
