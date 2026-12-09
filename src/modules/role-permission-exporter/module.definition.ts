import { defineModule } from '../../platform/contracts';
import { rolePermissionExporterManifest } from './module.manifest';

export default defineModule({
  manifest: rolePermissionExporterManifest,
  status: 'experimental',
  catalogOrder: 25,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
