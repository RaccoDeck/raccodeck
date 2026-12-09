import { defineModule } from '../../platform/contracts';
import { scriptPerformanceAnalyserManifest } from './module.manifest';

export default defineModule({
  manifest: scriptPerformanceAnalyserManifest,
  status: 'experimental',
  catalogOrder: 145,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
