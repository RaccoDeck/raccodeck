import { defineModule } from '../../platform/contracts';
import { scriptLogLiveModeManifest } from './module.manifest';

export default defineModule({
  manifest: scriptLogLiveModeManifest,
  status: 'experimental',
  catalogOrder: 94,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
