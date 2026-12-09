import { defineModule } from '../../platform/contracts';
import { focusModeManifest } from './module.manifest';

export default defineModule({
  manifest: focusModeManifest,
  status: 'experimental',
  catalogOrder: 116,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
