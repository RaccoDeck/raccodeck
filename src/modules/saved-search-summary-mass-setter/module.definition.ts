import { defineModule } from '../../platform/contracts';
import { savedSearchSummaryMassSetterManifest } from './module.manifest';

export default defineModule({
  manifest: savedSearchSummaryMassSetterManifest,
  status: 'experimental',
  catalogOrder: 81,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
