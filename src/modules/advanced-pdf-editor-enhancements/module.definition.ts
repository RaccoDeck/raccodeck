import { defineModule } from '../../platform/contracts';
import { advancedPdfEditorEnhancementsManifest } from './module.manifest';

export default defineModule({
  manifest: advancedPdfEditorEnhancementsManifest,
  status: 'absorbed',
  catalogOrder: 1007,
  absorbedBy: 'advanced-pdf-template-documenter',
  loaders: {

  },
});
