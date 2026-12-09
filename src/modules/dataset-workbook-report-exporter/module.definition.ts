import { defineModule } from '../../platform/contracts';
import { datasetWorkbookReportExporterManifest } from './module.manifest';

export default defineModule({
  manifest: datasetWorkbookReportExporterManifest,
  status: 'experimental',
  catalogOrder: 38,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
