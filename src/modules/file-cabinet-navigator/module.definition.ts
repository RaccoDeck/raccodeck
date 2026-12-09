import { defineModule } from '../../platform/contracts';
import { fileCabinetNavigatorManifest } from './module.manifest';

export default defineModule({
  manifest: fileCabinetNavigatorManifest,
  status: 'experimental',
  catalogOrder: 46,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
