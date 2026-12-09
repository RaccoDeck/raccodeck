import { defineModule } from '../../platform/contracts';
import { copySmartLinkManifest } from './module.manifest';

export default defineModule({
  manifest: copySmartLinkManifest,
  status: 'experimental',
  catalogOrder: 17,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
