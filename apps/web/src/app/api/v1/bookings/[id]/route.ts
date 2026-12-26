import { NextResponse } from 'next/server';
import { getSandboxState, makeProblem } from '@/lib/sandbox/store';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const state = getSandboxState();
  const booking = state.bookings.get(id) ?? state.bookings.get('br_labour_01');
  if (!booking) {
    return NextResponse.json(
      makeProblem(404, 'BOOKING_NOT_FOUND', 'Booking not found', `No booking found for ${id}`),
      { status: 404 },
    );
  }
  return NextResponse.json(booking);
}
