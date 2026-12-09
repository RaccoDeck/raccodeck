import { defineModule } from '../../platform/contracts';
import { sublistWorkbenchManifest } from './module.manifest';

export default defineModule({
  manifest: sublistWorkbenchManifest,
  status: 'experimental',
  catalogOrder: 42,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
