import { NextResponse } from 'next/server';
import { makeProblem } from '@/lib/sandbox/store';

export async function POST() {
  return NextResponse.json(
    makeProblem(
      422,
      'FINANCE_GATE_CLOSED',
      'Regulated finance prerequisites not met',
      'A verified official warehouse receipt, an approved regulated lender, and a Key Facts Statement (KFS) are required before any outbound referral.',
    ),
    { status: 422 },
  );
}
