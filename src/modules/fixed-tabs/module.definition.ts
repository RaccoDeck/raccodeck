import { defineModule } from '../../platform/contracts';
import { fixedTabsManifest } from './module.manifest';

export default defineModule({
  manifest: fixedTabsManifest,
  status: 'absorbed',
  catalogOrder: 1060,
  absorbedBy: 'fixed-sublist-headers',
  loaders: {

  },
});
