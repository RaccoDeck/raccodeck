import { defineModule } from '../../platform/contracts';
import { suiteRunnerGatedManifest } from './module.manifest';

export default defineModule({
  manifest: suiteRunnerGatedManifest,
  status: 'experimental',
  catalogOrder: 87,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
