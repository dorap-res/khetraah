import { NextResponse } from 'next/server';
import type { OtpVerifyInput } from '@/lib/api/generated';
import {
  getSandboxState,
  makeProblem,
  resolveDeepLinkToken,
  SESSION_COOKIE_NAME,
} from '@/lib/sandbox/store';

export async function POST(request: Request) {
  const body = (await request.json()) as OtpVerifyInput;
  const state = getSandboxState();

  const challenge = state.otpChallenges.get(body.challenge_id);
  const validCode = body.code === '123456' && (!challenge || challenge.expiresAtMs > Date.now());
  if (!validCode) {
    return NextResponse.json(
      makeProblem(422, 'INVALID_OTP', 'Invalid verification code', 'Enter the 6-digit verification code (sandbox: 123456).'),
      { status: 422 },
    );
  }

  const sessionId = `sess_${Date.now().toString(36)}`;
  state.sessions.add(sessionId);

  let redirectPath = '/home';
  if (body.deep_link_token) {
    const resolved = resolveDeepLinkToken(body.deep_link_token, true);
    if (resolved.status === 'VALID' && resolved.target_path) {
      redirectPath = resolved.target_path;
    }
  }

  const response = NextResponse.json({
    authenticated: true,
    account_id: 'farmer_a_demo',
    role: 'FARMER',
    locale: state.locale,
    redirect_path: redirectPath,
  });

  response.cookies.set(SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 8,
  });

  return response;
}
