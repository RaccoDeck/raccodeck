import { defineModule } from '../../platform/contracts';
import { suiteScriptModuleNavigatorManifest } from './module.manifest';

export default defineModule({
  manifest: suiteScriptModuleNavigatorManifest,
  status: 'experimental',
  catalogOrder: 99,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
