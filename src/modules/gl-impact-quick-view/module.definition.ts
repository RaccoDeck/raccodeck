import { defineModule } from '../../platform/contracts';
import { glImpactQuickViewManifest } from './module.manifest';

export default defineModule({
  manifest: glImpactQuickViewManifest,
  status: 'experimental',
  catalogOrder: 22,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
