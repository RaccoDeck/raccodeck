import { defineModule } from '../../platform/contracts';
import { configPageExporterManifest } from './module.manifest';

export default defineModule({
  manifest: configPageExporterManifest,
  status: 'experimental',
  catalogOrder: 40,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
