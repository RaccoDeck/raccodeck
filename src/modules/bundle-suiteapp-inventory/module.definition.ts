import { defineModule } from '../../platform/contracts';
import { bundleSuiteAppInventoryManifest } from './module.manifest';

export default defineModule({
  manifest: bundleSuiteAppInventoryManifest,
  status: 'experimental',
  catalogOrder: 37,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
