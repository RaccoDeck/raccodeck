import { defineModule } from '../../platform/contracts';
import { cacheInvalidationChecklistManifest } from './module.manifest';

export default defineModule({
  manifest: cacheInvalidationChecklistManifest,
  status: 'experimental',
  catalogOrder: 62,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
