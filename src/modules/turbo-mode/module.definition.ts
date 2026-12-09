import { defineModule } from '../../platform/contracts';
import { turboModeManifest } from './module.manifest';

export default defineModule({
  manifest: turboModeManifest,
  status: 'experimental',
  catalogOrder: 137,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
