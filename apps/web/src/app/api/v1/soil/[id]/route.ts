import { NextResponse } from 'next/server';
import { getSandboxState } from '@/lib/sandbox/store';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const state = getSandboxState();
  const report = state.soilReports.get(id) ?? state.soilReports.get('soil_demo_01')!;
  return NextResponse.json(report);
}
