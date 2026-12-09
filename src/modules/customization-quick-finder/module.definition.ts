import { defineModule } from '../../platform/contracts';
import { customizationQuickFinderManifest } from './module.manifest';

export default defineModule({
  manifest: customizationQuickFinderManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
