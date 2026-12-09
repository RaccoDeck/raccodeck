import { defineModule } from '../../platform/contracts';
import { accountSwitcherGroupingManifest } from './module.manifest';

export default defineModule({
  manifest: accountSwitcherGroupingManifest,
  status: 'absorbed',
  catalogOrder: 1004,
  absorbedBy: 'role-account-switcher',
  loaders: {

  },
});
