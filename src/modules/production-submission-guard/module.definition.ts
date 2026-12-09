import { defineModule } from '../../platform/contracts';
import { productionSubmissionGuardManifest } from './module.manifest';

export default defineModule({
  manifest: productionSubmissionGuardManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
