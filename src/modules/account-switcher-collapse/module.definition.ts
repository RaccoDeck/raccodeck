import { defineModule } from '../../platform/contracts';
import { accountSwitcherCollapseManifest } from './module.manifest';

export default defineModule({
  manifest: accountSwitcherCollapseManifest,
  status: 'absorbed',
  catalogOrder: 1003,
  absorbedBy: 'role-account-switcher',
  loaders: {

  },
});
