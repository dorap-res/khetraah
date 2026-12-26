import { NextResponse } from 'next/server';
import type { ConfirmQuoteInput } from '@/lib/api/generated';
import { confirmQuoteInSandbox } from '@/lib/sandbox/store';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const body = (await request.json()) as ConfirmQuoteInput;
  const idempotencyKey = request.headers.get('Idempotency-Key');
  const result = confirmQuoteInSandbox(id, body, idempotencyKey);
  return NextResponse.json(result.body, { status: result.status });
}
