import { defineModule } from '../../platform/contracts';
import { saveAndEditButtonManifest } from './module.manifest';

export default defineModule({
  manifest: saveAndEditButtonManifest,
  status: 'experimental',
  catalogOrder: 79,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
