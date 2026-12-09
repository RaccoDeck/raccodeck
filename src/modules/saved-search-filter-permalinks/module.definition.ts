import { defineModule } from '../../platform/contracts';
import { savedSearchFilterPermalinksManifest } from './module.manifest';

export default defineModule({
  manifest: savedSearchFilterPermalinksManifest,
  status: 'experimental',
  catalogOrder: 195,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
