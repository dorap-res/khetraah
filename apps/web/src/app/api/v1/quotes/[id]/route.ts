import { NextResponse } from 'next/server';
import { getSandboxState, makeProblem } from '@/lib/sandbox/store';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const state = getSandboxState();
  const quote = state.quotes.get(id) ?? state.quotes.get('q_machine_2');
  if (!quote) {
    return NextResponse.json(
      makeProblem(404, 'QUOTE_NOT_FOUND', 'Quote not found', `Quote ${id} not found`),
      { status: 404 },
    );
  }
  return NextResponse.json(quote);
}
