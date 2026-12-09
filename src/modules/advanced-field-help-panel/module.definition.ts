import { defineModule } from '../../platform/contracts';
import { advancedFieldHelpPanelManifest } from './module.manifest';

export default defineModule({
  manifest: advancedFieldHelpPanelManifest,
  status: 'experimental',
  catalogOrder: 76,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
