import { NextResponse } from 'next/server';
import type { CreateSupportCaseInput } from '@/lib/api/generated';
import { getSandboxState } from '@/lib/sandbox/store';

export async function GET() {
  return NextResponse.json({ cases: getSandboxState().supportCases });
}

export async function POST(request: Request) {
  const body = (await request.json()) as CreateSupportCaseInput;
  const state = getSandboxState();
  const created = {
    case_id: `SUP-${String(state.supportCases.length + 101)}`,
    status: 'OPEN',
    category: body.category || 'GENERAL',
    summary: body.summary,
    created_at: new Date().toISOString(),
  };
  state.supportCases.unshift(created);
  return NextResponse.json(created, { status: 201 });
}
