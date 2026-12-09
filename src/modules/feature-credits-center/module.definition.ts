import { defineModule } from '../../platform/contracts';
import { featureCreditsCenterManifest } from './module.manifest';

export default defineModule({
  manifest: featureCreditsCenterManifest,
  status: 'experimental',
  catalogOrder: 72,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
