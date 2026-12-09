import { defineModule } from '../../platform/contracts';
import { multiselectResizerManifest } from './module.manifest';

export default defineModule({
  manifest: multiselectResizerManifest,
  status: 'experimental',
  catalogOrder: 102,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
