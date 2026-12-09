import { defineModule } from '../../platform/contracts';
import { scriptFileLabManifest } from './module.manifest';

export default defineModule({
  manifest: scriptFileLabManifest,
  status: 'experimental',
  catalogOrder: 96,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
