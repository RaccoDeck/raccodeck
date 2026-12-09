import { defineModule } from '../../platform/contracts';
import { navManagerManifest } from './module.manifest';

export default defineModule({
  manifest: navManagerManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
