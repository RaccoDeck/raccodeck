import { defineModule } from '../../platform/contracts';
import { scriptLogExporterManifest } from './module.manifest';

export default defineModule({
  manifest: scriptLogExporterManifest,
  status: 'experimental',
  catalogOrder: 36,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
