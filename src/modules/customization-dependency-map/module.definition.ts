import { defineModule } from '../../platform/contracts';
import { customizationDependencyMapManifest } from './module.manifest';

export default defineModule({
  manifest: customizationDependencyMapManifest,
  status: 'experimental',
  catalogOrder: 9,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
