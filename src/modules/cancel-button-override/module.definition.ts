import { defineModule } from '../../platform/contracts';
import { cancelButtonOverrideManifest } from './module.manifest';

export default defineModule({
  manifest: cancelButtonOverrideManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
