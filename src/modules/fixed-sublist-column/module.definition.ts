import { defineModule } from '../../platform/contracts';
import { fixedSublistColumnManifest } from './module.manifest';

export default defineModule({
  manifest: fixedSublistColumnManifest,
  status: 'absorbed',
  catalogOrder: 1057,
  absorbedBy: 'fixed-sublist-headers',
  loaders: {

  },
});
