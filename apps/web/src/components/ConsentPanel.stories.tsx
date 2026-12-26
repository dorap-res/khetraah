import type { Meta, StoryObj } from '@storybook/react';
import { ConsentPanel } from './ConsentPanel';

const meta: Meta<typeof ConsentPanel> = {
  title: 'Guardrails/ConsentPanel',
  component: ConsentPanel,
};

export default meta;
type Story = StoryObj<typeof ConsentPanel>;

export const QuoteReplacementConsent: Story = {
  args: {
    title: 'Confirm Revised Machine Quote (Provider B)',
    actorRole: 'Farmer',
    quoteRevision: 2,
    expiresAtLabel: 'Thu, 31 Dec 2026, 6:30 pm IST (Asia/Kolkata)',
    impactedTasks: [
      {
        id: 'task_labour',
        label: 'Impacted task: Manual cleanup (Sat, 2 Jan 2027)',
        options: [
          { value: 'KEEP_CONFIRMED', label: 'Keep Saturday cleanup confirmed' },
          { value: 'REQUEST_RESCHEDULE', label: 'Request reschedule' },
        ],
      },
    ],
    financialRecipient: 'Provider B · Sample CHC',
    recipientApproved: true,
    sharedFields: ['Coarse village zone', 'Work window', 'Implement type'],
    purpose: 'Request replacement rotavator slot (₹2,700; +₹300 delta)',
    submitLabel: 'Request Provider B',
    onBack: () => {},
    onSubmit: () => {},
    onSupportClick: () => {},
  },
};

export const FinanceConsentBlockedWhenPartnerUnapproved: Story = {
  args: {
    title: 'Regulated Finance Referral Consent (KR-13)',
    actorRole: 'Farmer',
    quoteRevision: 1,
    expiresAtLabel: 'Thu, 31 Dec 2026, 6:30 pm IST (Asia/Kolkata)',
    impactedTasks: [],
    financialRecipient: 'No approved regulated lender connected',
    recipientApproved: false,
    sharedFields: ['Verified e-NWR reference'],
    purpose: 'Evaluate regulated warehouse receipt financing offers',
    submitLabel: 'Submit finance referral',
    onBack: () => {},
    onSubmit: () => {},
    onSupportClick: () => {},
  },
};
