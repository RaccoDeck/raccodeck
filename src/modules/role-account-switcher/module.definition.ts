import { defineModule } from '../../platform/contracts';
import { roleAccountSwitcherManifest } from './module.manifest';

export default defineModule({
  manifest: roleAccountSwitcherManifest,
  status: 'experimental',
  catalogOrder: 129,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
