import { defineModule } from '../../platform/contracts';
import { fieldSublistMetadataManifest } from './module.manifest';

export default defineModule({
  manifest: fieldSublistMetadataManifest,
  status: 'experimental',
  catalogOrder: 82,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
