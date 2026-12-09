import { defineModule } from '../../platform/contracts';
import { helpCenterEnhancerManifest } from './module.manifest';

export default defineModule({
  manifest: helpCenterEnhancerManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
