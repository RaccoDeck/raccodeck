import { defineModule } from '../../platform/contracts';
import { advancedPdfFormatterDiffManifest } from './module.manifest';

export default defineModule({
  manifest: advancedPdfFormatterDiffManifest,
  status: 'experimental',
  catalogOrder: 147,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
