import { defineModule } from '../../platform/contracts';
import { fixedSublistHeadersManifest } from './module.manifest';

export default defineModule({
  manifest: fixedSublistHeadersManifest,
  status: 'experimental',
  catalogOrder: 115,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
