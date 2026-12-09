import { defineModule } from '../../platform/contracts';
import { suiteletActionsManifest } from './module.manifest';

export default defineModule({
  manifest: suiteletActionsManifest,
  status: 'absorbed',
  catalogOrder: 1152,
  absorbedBy: 'suitelet-context-panel',
  loaders: {

  },
});
