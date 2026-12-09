import { defineModule } from '../../platform/contracts';
import { scriptConcurrencyHeatmapManifest } from './module.manifest';

export default defineModule({
  manifest: scriptConcurrencyHeatmapManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
