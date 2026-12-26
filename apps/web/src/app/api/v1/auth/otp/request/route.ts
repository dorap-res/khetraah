import { NextResponse } from 'next/server';
import { getSandboxState } from '@/lib/sandbox/store';

export async function POST() {
  const state = getSandboxState();
  const challengeId = `otp_${Date.now().toString(36)}`;
  const expiresAtMs = Date.now() + 5 * 60 * 1000;
  state.otpChallenges.set(challengeId, { code: '123456', expiresAtMs });

  return NextResponse.json(
    {
      challenge_id: challengeId,
      expires_at: new Date(expiresAtMs).toISOString(),
      attempts_remaining: 3,
    },
    { status: 202 },
  );
}
