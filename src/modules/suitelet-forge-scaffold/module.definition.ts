import { defineModule } from '../../platform/contracts';
import { suiteletForgeScaffoldManifest } from './module.manifest';

export default defineModule({
  manifest: suiteletForgeScaffoldManifest,
  status: 'experimental',
  catalogOrder: 33,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
