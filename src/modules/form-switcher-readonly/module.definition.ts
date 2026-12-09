import { defineModule } from '../../platform/contracts';
import { formSwitcherReadonlyManifest } from './module.manifest';

export default defineModule({
  manifest: formSwitcherReadonlyManifest,
  status: 'experimental',
  catalogOrder: 75,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
