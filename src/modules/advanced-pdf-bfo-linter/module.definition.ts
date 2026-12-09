import { defineModule } from '../../platform/contracts';
import { advancedPdfBfoLinterManifest } from './module.manifest';

export default defineModule({
  manifest: advancedPdfBfoLinterManifest,
  status: 'experimental',
  catalogOrder: 56,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
