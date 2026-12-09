import { defineModule } from '../../platform/contracts';
import { scriptWorkspaceHelperManifest } from './module.manifest';

export default defineModule({
  manifest: scriptWorkspaceHelperManifest,
  status: 'experimental',
  catalogOrder: 29,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
