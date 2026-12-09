import { defineModule } from '../../platform/contracts';
import { glImpactLiveSimulatorManifest } from './module.manifest';

export default defineModule({
  manifest: glImpactLiveSimulatorManifest,
  status: 'experimental',
  catalogOrder: 182,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
