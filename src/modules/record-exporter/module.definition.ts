import { defineModule } from '../../platform/contracts';
import { recordExporterManifest } from './module.manifest';

export default defineModule({
  manifest: recordExporterManifest,
  status: 'experimental',
  catalogOrder: 16,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
