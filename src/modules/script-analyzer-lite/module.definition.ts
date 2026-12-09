import { defineModule } from '../../platform/contracts';
import { scriptAnalyzerLiteManifest } from './module.manifest';

export default defineModule({
  manifest: scriptAnalyzerLiteManifest,
  status: 'experimental',
  catalogOrder: 88,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
