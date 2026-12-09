import { defineModule } from '../../platform/contracts';
import { smallerNavigationOptionsManifest } from './module.manifest';

export default defineModule({
  manifest: smallerNavigationOptionsManifest,
  status: 'absorbed',
  catalogOrder: 1142,
  absorbedBy: 'fixed-sublist-headers',
  loaders: {

  },
});
