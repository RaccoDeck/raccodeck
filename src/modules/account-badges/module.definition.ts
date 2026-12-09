import { defineModule } from '../../platform/contracts';
import { accountBadgesManifest } from './module.manifest';

export default defineModule({
  manifest: accountBadgesManifest,
  status: 'experimental',
  catalogOrder: 133,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
