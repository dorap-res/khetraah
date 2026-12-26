'use client';

import React from 'react';
import { formatQuantityWithOriginalUnit } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';
import type { PlotFixture } from '@/fixtures/kr001';

export interface PlotSelectorProps {
  plots: PlotFixture[];
  activePlotId: string;
  onSelectPlot: (plotId: string) => void;
}

export function PlotSelector({ plots, activePlotId, onSelectPlot }: PlotSelectorProps) {
  const { locale, messages } = useLocale();
  const active = plots.find((p) => p.id === activePlotId) ?? plots[0];

  return (
    <section className="kr-card" aria-label={messages.plotLabel}>
      <div className="kr-field">
        <label htmlFor="kr-plot-selector">{messages.plotLabel}</label>
        <select
          id="kr-plot-selector"
          className="kr-select"
          value={activePlotId}
          onChange={(e) => onSelectPlot(e.target.value)}
        >
          {plots.map((plot) => (
            <option key={plot.id} value={plot.id}>
              {plot.label} · {plot.areaValue} {plot.areaUnit} ({plot.season} · {plot.crop})
            </option>
          ))}
        </select>
      </div>
      <p className="kr-muted">
        {formatQuantityWithOriginalUnit(active.areaValue, active.areaUnit, active.approxHa, locale)} ·{' '}
        {active.season} · {active.crop}
      </p>
    </section>
  );
}
