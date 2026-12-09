import { defineModule } from '../../platform/contracts';
import { accountBadgeColorsManifest } from './module.manifest';

export default defineModule({
  manifest: accountBadgeColorsManifest,
  status: 'experimental',
  catalogOrder: 134,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
