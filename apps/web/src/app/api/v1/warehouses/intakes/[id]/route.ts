import { NextResponse } from 'next/server';
import { getSandboxState } from '@/lib/sandbox/store';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const state = getSandboxState();
  const intake = state.warehouseIntakes.get(id) ?? state.warehouseIntakes.get('wh_demo_01')!;
  return NextResponse.json(intake);
}
