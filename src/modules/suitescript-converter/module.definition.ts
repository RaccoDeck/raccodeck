import { defineModule } from '../../platform/contracts';
import { suiteScriptConverterManifest } from './module.manifest';

export default defineModule({
  manifest: suiteScriptConverterManifest,
  status: 'experimental',
  catalogOrder: 89,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
