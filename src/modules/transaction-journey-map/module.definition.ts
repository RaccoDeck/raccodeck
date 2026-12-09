import { defineModule } from '../../platform/contracts';
import { transactionJourneyMapManifest } from './module.manifest';

export default defineModule({
  manifest: transactionJourneyMapManifest,
  status: 'experimental',
  catalogOrder: 11,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
