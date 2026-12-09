import { defineModule } from '../../platform/contracts';
import { consoleModuleLoaderManifest } from './module.manifest';

export default defineModule({
  manifest: consoleModuleLoaderManifest,
  status: 'experimental',
  catalogOrder: 130,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
