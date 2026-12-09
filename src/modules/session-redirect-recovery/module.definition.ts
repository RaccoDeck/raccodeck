import { defineModule } from '../../platform/contracts';
import { sessionRedirectRecoveryManifest } from './module.manifest';

export default defineModule({
  manifest: sessionRedirectRecoveryManifest,
  status: 'experimental',
  catalogOrder: 136,
  loaders: {
    background: () => import('./module.entry').then((module) => module.default),
  },
});
