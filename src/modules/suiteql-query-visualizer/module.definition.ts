import { defineModule } from '../../platform/contracts';
import { suiteqlQueryVisualizerManifest } from './module.manifest';

export default defineModule({
  manifest: suiteqlQueryVisualizerManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
