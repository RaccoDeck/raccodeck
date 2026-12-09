import { defineModule } from '../../platform/contracts';
import { suiteScriptVisibleFileSearchManifest } from './module.manifest';

export default defineModule({
  manifest: suiteScriptVisibleFileSearchManifest,
  status: 'experimental',
  catalogOrder: 53,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
