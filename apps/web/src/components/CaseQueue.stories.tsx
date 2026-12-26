import type { Meta, StoryObj } from '@storybook/react';
import { CaseQueue } from './CaseQueue';

const meta: Meta<typeof CaseQueue> = {
  title: 'Guardrails/CaseQueue',
  component: CaseQueue,
};

export default meta;
type Story = StoryObj<typeof CaseQueue>;

export const OpenEvidenceCountsBothUnverifiedStates: Story = {
  args: {
    openHelpTickets: 1,
    items: [
      {
        id: 'KR-1041',
        title: 'East field · Provider A breakdown',
        category: 'DEPENDENCY_RISK',
        status: 'CANCELLED',
        deadlineLabel: 'Fri, 1 Jan 2027, 4:00 pm IST',
        summary: 'Machine cancelled; Saturday manual cleanup at predecessor risk.',
      },
      {
        id: 'KR-1043',
        title: 'Soil evidence · ambiguous P unit',
        category: 'EVIDENCE',
        status: 'NEEDS_CORRECTION',
        deadlineLabel: 'Before input purchase',
        summary: 'Phosphorus unit unclear. Counted in open evidence cases.',
      },
      {
        id: 'KR-1044',
        title: 'Seed lot SB-4421 · registry unavailable',
        category: 'EVIDENCE',
        status: 'SOURCE_UNAVAILABLE',
        deadlineLabel: 'Before sowing',
        summary: 'Official registry unreachable. Counted in open evidence cases.',
      },
    ],
  },
};
