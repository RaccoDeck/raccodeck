import { defineModule } from '../../platform/contracts';
import { sessionHealthDiagnosticsManifest } from './module.manifest';

export default defineModule({
  manifest: sessionHealthDiagnosticsManifest,
  status: 'experimental',
  catalogOrder: 124,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
