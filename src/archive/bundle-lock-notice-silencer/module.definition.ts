import { defineModule } from '../../platform/contracts';
import { bundleLockNoticeSilencerManifest } from './module.manifest';

export default defineModule({
  manifest: bundleLockNoticeSilencerManifest,
  status: 'experimental',
  catalogOrder: 107,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
