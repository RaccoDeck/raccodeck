import { defineModule } from '../../platform/contracts';
import { sublistShiftRangeSelectManifest } from './module.manifest';

export default defineModule({
  manifest: sublistShiftRangeSelectManifest,
  status: 'experimental',
  catalogOrder: 44,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
