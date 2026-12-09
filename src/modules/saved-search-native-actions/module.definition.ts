import { defineModule } from '../../platform/contracts';
import { savedSearchNativeActionsManifest } from './module.manifest';

export default defineModule({
  manifest: savedSearchNativeActionsManifest,
  status: 'experimental',
  catalogOrder: 80.1,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
