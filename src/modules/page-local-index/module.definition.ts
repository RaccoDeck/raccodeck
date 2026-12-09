import { defineModule } from '../../platform/contracts';
import { pageLocalIndexManifest } from './module.manifest';

export default defineModule({
  manifest: pageLocalIndexManifest,
  status: 'experimental',
  catalogOrder: 121,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
