import { defineModule } from '../../platform/contracts';
import { suiteQlScratchpadReadonlyManifest } from './module.manifest';

export default defineModule({
  manifest: suiteQlScratchpadReadonlyManifest,
  status: 'experimental',
  catalogOrder: 85,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
