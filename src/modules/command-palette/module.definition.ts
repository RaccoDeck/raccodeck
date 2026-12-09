import { defineModule } from '../../platform/contracts';
import { commandPaletteManifest } from './module.manifest';

export default defineModule({
  manifest: commandPaletteManifest,
  status: 'experimental',
  catalogOrder: 120,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
