import { defineModule } from '../../platform/contracts';
import { filingCabinetUploadManifest } from './module.manifest';

export default defineModule({
  manifest: filingCabinetUploadManifest,
  status: 'experimental',
  catalogOrder: 48,
  loaders: {
    content: () => import('./secured-entry').then((module) => module.default),
  },
});
