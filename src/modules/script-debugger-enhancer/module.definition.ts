import { defineModule } from '../../platform/contracts';
import { scriptDebuggerEnhancerManifest } from './module.manifest';

export default defineModule({
  manifest: scriptDebuggerEnhancerManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
