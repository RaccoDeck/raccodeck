import { defineModule } from '../../platform/contracts';
import { menuPathCopierManifest } from './module.manifest';

export default defineModule({
  manifest: menuPathCopierManifest,
  status: 'experimental',
  catalogOrder: 60,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
