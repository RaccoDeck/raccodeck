import { defineModule } from '../../platform/contracts';
import { compatibilityMatrixManifest } from './module.manifest';

export default defineModule({
  manifest: compatibilityMatrixManifest,
  status: 'experimental',
  catalogOrder: 73,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
