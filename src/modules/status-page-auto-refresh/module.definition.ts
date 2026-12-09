import { defineModule } from '../../platform/contracts';
import { statusPageAutoRefreshManifest } from './module.manifest';

export default defineModule({
  manifest: statusPageAutoRefreshManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
