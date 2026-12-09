import { defineModule } from '../../platform/contracts';
import { bundleDropdownEnhancerManifest } from './module.manifest';

export default defineModule({
  manifest: bundleDropdownEnhancerManifest,
  status: 'experimental',
  catalogOrder: 106,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
