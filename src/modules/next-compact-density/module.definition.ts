import { defineModule } from '../../platform/contracts';
import { nextCompactDensityManifest } from './module.manifest';

export default defineModule({
  manifest: nextCompactDensityManifest, status: 'experimental', catalogOrder: 1003,
  loaders: { content: () => import('./module.entry').then(module => module.default) },
});
