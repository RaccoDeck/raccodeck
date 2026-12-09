import { defineModule } from '../../platform/contracts';
import { moreRecordActionsManifest } from './module.manifest';

export default defineModule({
  manifest: moreRecordActionsManifest,
  status: 'absorbed',
  catalogOrder: 1076,
  absorbedBy: 'contextual-actions-toolbar',
  loaders: {

  },
});
