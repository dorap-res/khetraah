import { NextResponse } from 'next/server';
import { getSandboxState } from '@/lib/sandbox/store';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const state = getSandboxState();
  const intake = state.warehouseIntakes.get(id) ?? state.warehouseIntakes.get('wh_demo_01')!;
  intake.status = 'INTAKE_REQUESTED';
  return NextResponse.json(intake);
}
