import { defineModule } from '../../platform/contracts';
import { advancedPdfTemplateDocumenterManifest } from './module.manifest';

export default defineModule({
  manifest: advancedPdfTemplateDocumenterManifest,
  status: 'experimental',
  catalogOrder: 57,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
