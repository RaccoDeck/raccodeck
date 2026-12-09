import type { FeatureEntry } from '../../core/feature-contract';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { renderVisibleTableExporterPanel } from './panel';

export * from './visible-table-export';
export { renderVisibleTableExporterPanel } from './panel';

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'visible-table-exporter', context });
  },
  renderPanel: renderVisibleTableExporterPanel,
};

export default entry;
