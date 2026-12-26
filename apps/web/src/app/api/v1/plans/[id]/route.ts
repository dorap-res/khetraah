import { NextResponse } from 'next/server';
import { getSandboxState } from '@/lib/sandbox/store';

export async function GET() {
  return NextResponse.json(getSandboxState().plan);
}
