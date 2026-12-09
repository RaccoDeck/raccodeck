import { defineModule } from '../../platform/contracts';
import { quickSearchPaletteManifest } from './module.manifest';

export default defineModule({
  manifest: quickSearchPaletteManifest,
  status: 'experimental',
  catalogOrder: 63,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
