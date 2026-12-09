import { defineModule } from '../../platform/contracts';
import { pageDiagnosticsManifest } from './module.manifest';

export default defineModule({
  manifest: pageDiagnosticsManifest,
  status: 'experimental',
  catalogOrder: 77,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
