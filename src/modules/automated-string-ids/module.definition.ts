import { defineModule } from '../../platform/contracts';
import { automatedStringIdsManifest } from './module.manifest';

export default defineModule({
  manifest: automatedStringIdsManifest,
  status: 'experimental',
  catalogOrder: 35,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
