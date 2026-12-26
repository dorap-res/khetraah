import type { Meta, StoryObj } from '@storybook/react';
import { MeterAttendanceReview } from './MeterAttendanceReview';

const meta: Meta<typeof MeterAttendanceReview> = {
  title: 'Guardrails/MeterAttendanceReview',
  component: MeterAttendanceReview,
};

export default meta;
type Story = StoryObj<typeof MeterAttendanceReview>;

export const SinglePartyAckBlocksPayment: Story = {
  args: {
    jobTitle: 'Prepare field · Rotavator',
    bookingAccepted: true,
    agreedBasisLabel: '2 hours × ₹1,175 + ₹300 transport + ₹50 fee',
    actualEvidenceLabel: 'Metered 2.0 hours on East field',
    providerAcknowledged: true,
    farmerAcknowledged: false,
    paymentConfirmed: false,
    settlementAmountPaise: 270_000,
  },
};

export const DualPartyAckEnablesPayment: Story = {
  args: {
    ...SinglePartyAckBlocksPayment.args,
    farmerAcknowledged: true,
    onConfirmPayment: () => {},
  },
};
