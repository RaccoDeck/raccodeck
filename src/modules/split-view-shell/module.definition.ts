import { defineModule } from '../../platform/contracts';
import { splitViewShellManifest } from './module.manifest';

export default defineModule({
  manifest: splitViewShellManifest,
  status: 'experimental',
  catalogOrder: 69,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
