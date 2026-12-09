import { defineModule } from '../../platform/contracts';
import { browserContextMenuManifest } from './module.manifest';

export default defineModule({
  manifest: browserContextMenuManifest,
  status: 'experimental',
  catalogOrder: 118,
  loaders: {
    background: () => import('./module.entry').then((module) => module.default),
  },
});
