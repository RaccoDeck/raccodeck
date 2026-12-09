import { defineModule } from '../../platform/contracts';
import { stockLensHoverManifest } from './module.manifest';

export default defineModule({
  manifest: stockLensHoverManifest,
  status: 'experimental',
  catalogOrder: 150,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
