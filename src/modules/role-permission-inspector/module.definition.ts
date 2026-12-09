import { defineModule } from '../../platform/contracts';
import { rolePermissionInspectorManifest } from './module.manifest';

export default defineModule({
  manifest: rolePermissionInspectorManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
