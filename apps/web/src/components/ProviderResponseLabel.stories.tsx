import type { Meta, StoryObj } from '@storybook/react';
import { ProviderResponseLabel } from './ProviderResponseLabel';

const meta: Meta<typeof ProviderResponseLabel> = {
  title: 'Guardrails/ProviderResponseLabel',
  component: ProviderResponseLabel,
};

export default meta;
type Story = StoryObj<typeof ProviderResponseLabel>;

export const VerifiedContractAwaitingSlot: Story = {
  args: {
    providerName: 'Provider B · Sample CHC',
    verificationStatus: 'VERIFIED',
    slotStatus: 'AWAITING_PROVIDER',
    scopeNote: 'Verified contract for Rotavator in Khed zone (contract verified ≠ slot accepted).',
  },
};

export const ConfirmedSlot: Story = {
  args: {
    providerName: 'Provider B · Sample CHC',
    verificationStatus: 'VERIFIED',
    slotStatus: 'CONFIRMED',
    scopeNote: 'Provider accepted Fri, 1 Jan 2027, 1:00–3:00 pm IST.',
    respondedAt: '31 Dec 2026, 5:45 pm IST',
  },
};
