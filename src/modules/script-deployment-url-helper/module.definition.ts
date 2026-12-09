import { defineModule } from '../../platform/contracts';
import { scriptDeploymentUrlHelperManifest } from './module.manifest';

export default defineModule({
  manifest: scriptDeploymentUrlHelperManifest,
  status: 'experimental',
  catalogOrder: 28,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
