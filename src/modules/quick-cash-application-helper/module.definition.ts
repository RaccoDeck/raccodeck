import { defineModule } from '../../platform/contracts';
import { quickCashApplicationHelperManifest } from './module.manifest';

export default defineModule({
  manifest: quickCashApplicationHelperManifest,
  status: 'experimental',
  catalogOrder: 21,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
