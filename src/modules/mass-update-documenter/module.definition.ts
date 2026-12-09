import { defineModule } from '../../platform/contracts';
import { massUpdateDocumenterManifest } from './module.manifest';

export default defineModule({
  manifest: massUpdateDocumenterManifest,
  status: 'experimental',
  catalogOrder: 59,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
