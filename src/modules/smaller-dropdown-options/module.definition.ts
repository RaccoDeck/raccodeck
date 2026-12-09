import { defineModule } from '../../platform/contracts';
import { smallerDropdownOptionsManifest } from './module.manifest';

export default defineModule({
  manifest: smallerDropdownOptionsManifest,
  status: 'absorbed',
  catalogOrder: 1141,
  absorbedBy: 'fixed-sublist-headers',
  loaders: {

  },
});
