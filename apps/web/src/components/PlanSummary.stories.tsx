import type { Meta, StoryObj } from '@storybook/react';
import { PlanSummary } from './PlanSummary';

const meta: Meta<typeof PlanSummary> = {
  title: 'Guardrails/PlanSummary',
  component: PlanSummary,
};

export default meta;
type Story = StoryObj<typeof PlanSummary>;

export const SeparateForecastCommittedAndActual: Story = {
  args: {
    plotLabel: 'East field · 2 acres (~0.81 ha)',
    seasonLabel: 'Rabi · Wheat',
    forecastPaise: 494_000,
    committedPaise: 224_000,
    actualPaidPaise: 0,
    budgetPaise: 500_000,
  },
};
