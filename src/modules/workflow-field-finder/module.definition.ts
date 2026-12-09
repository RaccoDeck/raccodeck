import { defineModule } from '../../platform/contracts';
import { workflowFieldFinderManifest } from './module.manifest';

export default defineModule({
  manifest: workflowFieldFinderManifest,
  status: 'experimental',
  catalogOrder: 55,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
