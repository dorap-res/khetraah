import type { Meta, StoryObj } from '@storybook/react';
import { ReceiptCard } from './ReceiptCard';

const meta: Meta<typeof ReceiptCard> = {
  title: 'Guardrails/ReceiptCard',
  component: ReceiptCard,
};

export default meta;
type Story = StoryObj<typeof ReceiptCard>;

export const ProviderIntakeOnlyNoReceiptVerifyAction: Story = {
  args: {
    commodity: 'Wheat',
    declaredQuantity: '20 quintals',
    normalizedKg: '2,000 kg',
    status: 'INTAKE_REQUESTED',
    actorRole: 'provider',
    onAcceptIntake: () => {},
    onRejectIntake: () => {},
  },
};

export const AuthorizedRepositoryReceiptVerified: Story = {
  args: {
    commodity: 'Wheat',
    declaredQuantity: '20 quintals',
    normalizedKg: '2,000 kg',
    status: 'RECEIPT_VERIFIED',
    actorRole: 'ops',
    authorizedReceipt: {
      sourceAuthority: 'WDRA Authorized Repository (Synthetic Sandbox Callback)',
      receiptReference: 'ENWR-KR-2027-000142',
      verifiedAt: '2 Jan 2027, 11:20 am IST',
    },
  },
};
