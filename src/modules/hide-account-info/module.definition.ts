import { defineModule } from '../../platform/contracts';
import { hideAccountInfoManifest } from './module.manifest';

export default defineModule({
  manifest: hideAccountInfoManifest,
  status: 'experimental',
  catalogOrder: 138,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
