import { defineModule } from '../../platform/contracts';
import { fileCabinetExplorerManifest } from './module.manifest';

export default defineModule({
  manifest: fileCabinetExplorerManifest,
  status: 'experimental',
  catalogOrder: 52,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
