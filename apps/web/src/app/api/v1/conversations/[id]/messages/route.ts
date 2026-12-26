import { NextResponse } from 'next/server';
import type { ConversationMessageInput } from '@/lib/api/generated';

export async function POST(request: Request) {
  const body = (await request.json()) as ConversationMessageInput;
  const text = (body.text ?? '').toLowerCase();

  const intents = [];
  if (text.includes('rotavator') || text.includes('tractor') || text.includes('machine') || text.includes('रोटावेटर') || text.includes('यंत्र')) {
    intents.push({
      skill: 'MACHINE',
      operation: 'ROTAVATOR',
      summary: 'East field · 2 acres (~0.81 ha) · Friday morning (proposal only)',
      needs_confirmation: ['exact_date', 'duration_hours'],
    });
  }
  if (text.includes('worker') || text.includes('labour') || text.includes('cleanup') || text.includes('मजदूर') || text.includes('मजूर')) {
    intents.push({
      skill: 'LABOUR',
      operation: 'MANUAL_CLEANUP',
      summary: '4 workers · Saturday shift after field preparation (proposal only)',
      needs_confirmation: ['shift_window', 'worker_count'],
    });
  }
  if (text.includes('soil') || text.includes('card') || text.includes('मृदा') || text.includes('माती')) {
    intents.push({
      skill: 'SOIL',
      operation: 'READ_CARD',
      summary: 'Review uploaded Soil Health Card before input purchase',
      needs_confirmation: ['media_scan', 'plot_match'],
    });
  }
  if (intents.length === 0) {
    intents.push({
      skill: 'PLAN',
      operation: 'CLARIFY_REQUEST',
      summary: body.text.trim(),
      needs_confirmation: ['operation_type', 'date_window', 'quantity'],
    });
  }

  return NextResponse.json(
    {
      job_id: `job_${Date.now().toString(36)}`,
      state: 'PROPOSAL_READY',
      business_action_executed: false,
      proposal_only: true,
      clarify: 'Confirm exact date, duration, and worker count before requesting quotes.',
      intents,
    },
    { status: 202 },
  );
}
