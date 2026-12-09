import { defineModule } from '../../platform/contracts';
import { snippetLibraryManifest } from './module.manifest';

export default defineModule({
  manifest: snippetLibraryManifest,
  status: 'experimental',
  catalogOrder: 71,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
