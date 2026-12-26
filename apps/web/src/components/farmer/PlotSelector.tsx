'use client';

import React from 'react';
import type { PlotSummary } from '@/lib/api/generated';
import { formatQuantityWithApprox } from '@/lib/i18n/formatters';

interface PlotSelectorProps {
  plots: PlotSummary[];
  selectedPlotId: string;
  onSelectPlot?: (plotId: string) => void;
}

export function PlotSelector({ plots, selectedPlotId, onSelectPlot }: PlotSelectorProps) {
  const active = plots.find((p) => p.id === selectedPlotId) ?? plots[0];
  if (!active) return null;

  const areaText = formatQuantityWithApprox(
    active.area_original.value,
    active.area_original.unit,
    active.area_original.approx_metric,
  );

  return (
    <section className="kr-plot-bar" aria-label="Active farm plot">
      <div className="kr-plot-meta">
        <strong>{active.label}</strong>
        <span className="kr-small">
          {areaText} · {active.season} · {active.crop_declared}
        </span>
      </div>
      {plots.length > 1 && onSelectPlot ? (
        <select
          className="kr-plot-select"
          aria-label="Select farm plot"
          value={active.id}
          onChange={(e) => onSelectPlot(e.target.value)}
        >
          {plots.map((plot) => (
            <option key={plot.id} value={plot.id}>
              {plot.label}
            </option>
          ))}
        </select>
      ) : (
        <span className="kr-tag">{active.location_precision === 'VILLAGE_ONLY' ? 'Village only' : active.location_precision}</span>
      )}
    </section>
  );
}
