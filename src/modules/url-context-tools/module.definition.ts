import { defineModule } from '../../platform/contracts';
import { urlContextToolsManifest } from './module.manifest';

export default defineModule({
  manifest: urlContextToolsManifest,
  status: 'experimental',
  catalogOrder: 67,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
