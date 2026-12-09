import { defineModule } from '../../platform/contracts';
import { recentNetSuitePagesManifest } from './module.manifest';

export default defineModule({
  manifest: recentNetSuitePagesManifest,
  status: 'experimental',
  catalogOrder: 122,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
