import { defineModule } from '../../platform/contracts';
import { smallerSublistHeadersManifest } from './module.manifest';

export default defineModule({
  manifest: smallerSublistHeadersManifest,
  status: 'absorbed',
  catalogOrder: 1143,
  absorbedBy: 'fixed-sublist-headers',
  loaders: {

  },
});
