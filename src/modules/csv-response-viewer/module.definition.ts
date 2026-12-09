import { defineModule } from '../../platform/contracts';
import { csvResponseViewerManifest } from './module.manifest';

export default defineModule({
  manifest: csvResponseViewerManifest,
  status: 'absorbed',
  catalogOrder: 1030,
  absorbedBy: 'csv-import-status-exporter',
  loaders: {

  },
});
