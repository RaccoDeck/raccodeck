import { defineModule } from '../../platform/contracts';
import { betterPageTitlesManifest } from './module.manifest';

export default defineModule({
  manifest: betterPageTitlesManifest,
  status: 'experimental',
  catalogOrder: 128,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
