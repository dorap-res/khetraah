"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";
import type { Plot } from "@/lib/api/generated";

interface PlotSelectorProps {
  plots: Plot[];
  selectedPlotId: string;
  onSelectPlot: (plotId: string) => void;
}

export function PlotSelector({ plots, selectedPlotId, onSelectPlot }: PlotSelectorProps) {
  const { t } = useI18n();
  const active = plots.find((p) => p.id === selectedPlotId) ?? plots[0];

  return (
    <div className="card">
      <div className="card-header">
        <div className="field" style={{ flex: "1 1 200px" }}>
          <label htmlFor="plot-selector">{t("plot.selectorLabel")}</label>
          <select
            id="plot-selector"
            value={selectedPlotId}
            onChange={(e) => onSelectPlot(e.target.value)}
          >
            {plots.map((plot) => (
              <option key={plot.id} value={plot.id}>
                {plot.label} · {plot.area_value} {plot.area_unit} ({plot.season} · {plot.crop_declared})
              </option>
            ))}
          </select>
        </div>
        {active && (
          <span className="badge badge-info">
            {active.area_value} {active.area_unit} (≈ {active.area_ha} ha) · {active.location_precision}
          </span>
        )}
      </div>
    </div>
  );
}
