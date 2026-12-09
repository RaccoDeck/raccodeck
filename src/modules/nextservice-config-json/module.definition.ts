import { defineModule } from '../../platform/contracts';
import { nextServiceConfigJsonManifest } from './module.manifest';

export default defineModule({
  manifest: nextServiceConfigJsonManifest,
  status: 'experimental',
  catalogOrder: 127,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
