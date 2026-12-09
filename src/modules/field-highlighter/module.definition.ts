import { defineModule } from '../../platform/contracts';
import { fieldHighlighterManifest } from './module.manifest';

export default defineModule({
  manifest: fieldHighlighterManifest,
  status: 'experimental',
  catalogOrder: 3,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
