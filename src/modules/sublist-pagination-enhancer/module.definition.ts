import { defineModule } from '../../platform/contracts';
import { sublistPaginationEnhancerManifest } from './module.manifest';

export default defineModule({
  manifest: sublistPaginationEnhancerManifest,
  status: 'experimental',
  catalogOrder: 45,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
