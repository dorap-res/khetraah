import { NextResponse } from 'next/server';
import type { AcknowledgeBookingInput } from '@/lib/api/generated';
import { getSandboxState, makeProblem } from '@/lib/sandbox/store';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const body = (await request.json()) as AcknowledgeBookingInput;
  const state = getSandboxState();
  const booking = state.bookings.get(id) ?? state.bookings.get('br_labour_01');
  if (!booking) {
    return NextResponse.json(
      makeProblem(404, 'BOOKING_NOT_FOUND', 'Booking not found', `No booking found for ${id}`),
      { status: 404 },
    );
  }
  booking.meter_review.actual_quantity = body.actual_quantity;
  booking.meter_review.farmer_acknowledged = body.accepted;
  booking.meter_review.variance_requires_review =
    body.actual_quantity !== booking.meter_review.agreed_quantity || !body.accepted;

  return NextResponse.json(booking);
}
