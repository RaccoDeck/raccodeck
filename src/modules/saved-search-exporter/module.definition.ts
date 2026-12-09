import { defineModule } from '../../platform/contracts';
import { savedSearchExporterManifest } from './module.manifest';

export default defineModule({
  manifest: savedSearchExporterManifest,
  status: 'experimental',
  catalogOrder: 80,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
