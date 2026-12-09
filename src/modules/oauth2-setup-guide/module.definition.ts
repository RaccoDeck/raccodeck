import { defineModule } from '../../platform/contracts';
import { oauth2SetupGuideManifest } from './module.manifest';

export default defineModule({
  manifest: oauth2SetupGuideManifest,
  status: 'experimental',
  catalogOrder: 65,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
