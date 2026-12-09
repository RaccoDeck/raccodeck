import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { HeatmapPanel, type HeatmapCellData, fetchDefaultHeatmapData, formatDuration, formatHour } from './HeatmapPanel';

export { formatDuration, formatHour, fetchDefaultHeatmapData, type HeatmapCellData } from './HeatmapPanel';

export function renderScriptConcurrencyHeatmapPanel(
  container: HTMLElement,
  context: FeatureContext,
  helpers?: FeaturePanelHelpers,
): void {
  container.innerHTML = '';
  const root = createRoot(container);
  context.scope?.add(() => {
    root.unmount();
  });

  flushSync(() => {
    root.render(
      React.createElement(HeatmapPanel, {
        onStatus: helpers?.setStatus,
      }),
    );
  });
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'script-concurrency-heatmap', context });
  },
  renderPanel(container, context, helpers) {
    renderScriptConcurrencyHeatmapPanel(container, context, helpers);
  },
};

export default entry;
