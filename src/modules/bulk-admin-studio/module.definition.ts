import { defineModule } from '../../platform/contracts';
import { bulkAdminStudioManifest } from './module.manifest';

export default defineModule({
  manifest: bulkAdminStudioManifest,
  status: 'experimental',
  catalogOrder: 7,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
