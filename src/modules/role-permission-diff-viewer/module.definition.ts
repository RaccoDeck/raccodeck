import { defineModule } from '../../platform/contracts';
import { rolePermissionDiffViewerManifest } from './module.manifest';

export default defineModule({
  manifest: rolePermissionDiffViewerManifest,
  status: 'experimental',
  catalogOrder: 24,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
