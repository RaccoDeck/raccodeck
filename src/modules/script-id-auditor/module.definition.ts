import { defineModule } from '../../platform/contracts';
import { scriptIdAuditorManifest } from './module.manifest';

export default defineModule({
  manifest: scriptIdAuditorManifest,
  status: 'experimental',
  catalogOrder: 34,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
