import { defineModule } from '../../platform/contracts';
import { recordDirectNavigatorManifest } from './module.manifest';

export default defineModule({
  manifest: recordDirectNavigatorManifest,
  status: 'experimental',
  catalogOrder: 64,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
