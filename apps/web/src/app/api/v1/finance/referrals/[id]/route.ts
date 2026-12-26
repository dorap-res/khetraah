import { NextResponse } from 'next/server';
import { getSandboxState } from '@/lib/sandbox/store';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const state = getSandboxState();
  const referral = state.financeReferrals.get(id) ?? state.financeReferrals.get('fin_demo_01')!;
  return NextResponse.json(referral);
}
