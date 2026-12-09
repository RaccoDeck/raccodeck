import { defineModule } from '../../platform/contracts';
import { csvImportStatusExporterManifest } from './module.manifest';

export default defineModule({
  manifest: csvImportStatusExporterManifest,
  status: 'experimental',
  catalogOrder: 39,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
