import { defineModule } from '../../platform/contracts';
import { roleFinderManifest } from './module.manifest';

export default defineModule({
  manifest: roleFinderManifest,
  status: 'absorbed',
  catalogOrder: 1110,
  absorbedBy: 'role-account-switcher',
  loaders: {

  },
});
