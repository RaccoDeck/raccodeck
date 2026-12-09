import { defineModule } from '../../platform/contracts';
import { bundleFolderNamesManifest } from './module.manifest';

export default defineModule({
  manifest: bundleFolderNamesManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
