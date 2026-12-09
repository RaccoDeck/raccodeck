import { defineModule } from '../../platform/contracts';
import { requiredFieldChecklistManifest } from './module.manifest';

export default defineModule({
  manifest: requiredFieldChecklistManifest,
  status: 'experimental',
  catalogOrder: 12,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
