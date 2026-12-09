import { defineModule } from '../../platform/contracts';
import { externalOrderLookupManifest } from './module.manifest';

export default defineModule({
  manifest: externalOrderLookupManifest,
  status: 'experimental',
  catalogOrder: 146,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
