import { defineModule } from '../../platform/contracts';
import { accountIdDisplayManifest } from './module.manifest';

export default defineModule({
  manifest: accountIdDisplayManifest,
  status: 'experimental',
  catalogOrder: 132,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
