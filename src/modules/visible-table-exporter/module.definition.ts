import { defineModule } from '../../platform/contracts';
import { visibleTableExporterManifest } from './module.manifest';

export default defineModule({
  manifest: visibleTableExporterManifest,
  status: 'experimental',
  catalogOrder: 41,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
