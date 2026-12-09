import { defineModule } from '../../platform/contracts';
import { environmentContextBannerManifest } from './module.manifest';

export default defineModule({
  manifest: environmentContextBannerManifest,
  status: 'experimental',
  catalogOrder: 117,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
