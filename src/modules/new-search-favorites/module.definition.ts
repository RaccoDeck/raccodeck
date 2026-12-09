import { defineModule } from '../../platform/contracts';
import { newSearchFavoritesManifest } from './module.manifest';

export default defineModule({
  manifest: newSearchFavoritesManifest,
  status: 'experimental',
  catalogOrder: 140,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
