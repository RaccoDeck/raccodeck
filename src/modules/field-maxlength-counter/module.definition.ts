import { defineModule } from '../../platform/contracts';
import { fieldMaxlengthCounterManifest } from './module.manifest';

export default defineModule({
  manifest: fieldMaxlengthCounterManifest,
  status: 'experimental',
  catalogOrder: 45,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
