import { defineModule } from '../../platform/contracts';
import { quickSearchCreationManifest } from './module.manifest';

export default defineModule({
  manifest: quickSearchCreationManifest,
  status: 'experimental',
  catalogOrder: 141,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
