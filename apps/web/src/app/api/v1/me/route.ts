import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import type { UpdateProfileInput } from '@/lib/api/generated';
import { getProfile, getSandboxState, SESSION_COOKIE_NAME } from '@/lib/sandbox/store';

export async function GET() {
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const authenticated = Boolean(sessionToken && getSandboxState().sessions.has(sessionToken));
  return NextResponse.json(getProfile(authenticated));
}

export async function PATCH(request: Request) {
  const body = (await request.json()) as UpdateProfileInput;
  const state = getSandboxState();
  if (body.locale === 'en-IN' || body.locale === 'hi-IN' || body.locale === 'mr-IN') {
    state.locale = body.locale;
  }
  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const authenticated = Boolean(sessionToken && state.sessions.has(sessionToken));
  return NextResponse.json(getProfile(authenticated));
}
