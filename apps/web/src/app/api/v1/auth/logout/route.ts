import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getSandboxState, SESSION_COOKIE_NAME } from '@/lib/sandbox/store';

export async function POST() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    getSandboxState().sessions.delete(token);
  }
  const response = NextResponse.json({ revoked: true });
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}
