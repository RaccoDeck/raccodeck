import { defineModule } from '../../platform/contracts';
import { presentationModeManifest } from './module.manifest';

export default defineModule({
  manifest: presentationModeManifest,
  status: 'experimental',
  catalogOrder: 0,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
