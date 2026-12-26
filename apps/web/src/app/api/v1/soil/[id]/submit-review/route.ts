import { NextResponse } from 'next/server';
import type { SubmitSoilReviewInput } from '@/lib/api/generated';
import { getSandboxState, makeProblem } from '@/lib/sandbox/store';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const body = (await request.json()) as SubmitSoilReviewInput;
  const state = getSandboxState();
  const report = state.soilReports.get(id) ?? state.soilReports.get('soil_demo_01')!;

  if (body.confirmed_plot_id !== report.plot_id) {
    return NextResponse.json(
      makeProblem(
        422,
        'PLOT_MISMATCH',
        'Plot mismatch',
        'The selected plot does not match the soil card plot. Obtain the correct report.',
      ),
      { status: 422 },
    );
  }

  report.status = 'REVIEW_PENDING';
  report.recommendation_released = false;
  return NextResponse.json(report);
}
