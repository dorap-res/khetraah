import type { Meta, StoryObj } from '@storybook/react';
import { EvidenceCard } from './EvidenceCard';
import { KR001_FIXTURE } from '@/domain/fixture';

const meta: Meta<typeof EvidenceCard> = {
  title: 'Guardrails/EvidenceCard',
  component: EvidenceCard,
};

export default meta;
type Story = StoryObj<typeof EvidenceCard>;

export const SoilNeedsCorrection: Story = {
  args: {
    ...KR001_FIXTURE.soilEvidence,
  },
};

export const SeedSourceUnavailable: Story = {
  args: {
    ...KR001_FIXTURE.seedEvidence,
  },
};

export const SeedMismatchWarning: Story = {
  args: {
    ...KR001_FIXTURE.seedEvidence,
    status: 'MISMATCH',
    warning:
      'SEED-04 mismatch: Label variety/lot does not match the Rabi wheat plot record. Never mark as genuine.',
  },
};
