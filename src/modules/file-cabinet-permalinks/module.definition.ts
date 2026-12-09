import { defineModule } from '../../platform/contracts';
import { fileCabinetPermalinksManifest } from './module.manifest';

export default defineModule({
  manifest: fileCabinetPermalinksManifest,
  status: 'experimental',
  catalogOrder: 188,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
