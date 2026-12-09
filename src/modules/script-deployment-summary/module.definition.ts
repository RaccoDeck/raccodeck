import { defineModule } from '../../platform/contracts';
import { scriptDeploymentSummaryManifest } from './module.manifest';

export default defineModule({
  manifest: scriptDeploymentSummaryManifest,
  status: 'experimental',
  catalogOrder: 27,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
