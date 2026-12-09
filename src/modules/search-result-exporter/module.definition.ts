import { defineModule } from '../../platform/contracts';
import { searchResultExporterManifest } from './module.manifest';

export default defineModule({
  manifest: searchResultExporterManifest,
  status: 'experimental',
  catalogOrder: 84,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
