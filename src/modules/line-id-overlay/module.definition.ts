import { defineModule } from '../../platform/contracts';
import { lineIdOverlayManifest } from './module.manifest';

export default defineModule({
  manifest: lineIdOverlayManifest,
  status: 'experimental',
  catalogOrder: 139,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
