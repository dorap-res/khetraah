import type { Meta, StoryObj } from '@storybook/react';
import { OfflineNotice } from './OfflineNotice';

const meta: Meta<typeof OfflineNotice> = {
  title: 'Guardrails/OfflineNotice',
  component: OfflineNotice,
};

export default meta;
type Story = StoryObj<typeof OfflineNotice>;

export const OfflineWithPendingDraft: Story = {
  args: {
    isOffline: true,
    drafts: [
      {
        id: 'draft-1',
        idempotencyKey: 'idem-kr04-001',
        surface: 'farmer',
        actionType: 'CONFIRM_REPLACEMENT_QUOTE',
        label: 'Provider B quote confirmation (Revision 2, +₹300)',
        payload: { quoteId: 'quote_machine_b' },
        quoteRevision: 2,
        createdAt: 1767139200000,
        expiresAt: 1767225600000,
        status: 'DRAFT_NOT_SENT',
        attempts: 0,
      },
    ],
  },
};

export const ReconnectedWithStaleQuoteRevision: Story = {
  args: {
    isOffline: false,
    drafts: [
      {
        id: 'draft-2',
        idempotencyKey: 'idem-kr04-002',
        surface: 'farmer',
        actionType: 'CONFIRM_REPLACEMENT_QUOTE',
        label: 'Provider B quote confirmation (Revision 2, expired)',
        payload: { quoteId: 'quote_machine_b' },
        quoteRevision: 2,
        createdAt: 1767139200000,
        expiresAt: 1767225600000,
        status: 'RETRY_NEEDED_STALE',
        attempts: 1,
      },
    ],
  },
};
