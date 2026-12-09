import { defineModule } from '../../platform/contracts';
import { restLogExporterManifest } from './module.manifest';

export default defineModule({
  manifest: restLogExporterManifest,
  status: 'experimental',
  catalogOrder: 144,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
