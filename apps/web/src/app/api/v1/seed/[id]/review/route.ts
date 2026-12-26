import { NextResponse } from 'next/server';
import { getSandboxState } from '@/lib/sandbox/store';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const state = getSandboxState();
  const check = state.seedChecks.get(id) ?? state.seedChecks.get('seed_demo_01')!;
  check.status = 'REVIEW_PENDING';
  check.authoritative_match = false;
  check.physical_authenticity = 'NOT_ESTABLISHED';
  return NextResponse.json(check);
}
