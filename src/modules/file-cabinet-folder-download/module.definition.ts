import { defineModule } from '../../platform/contracts';
import { fileCabinetFolderDownloadManifest } from './module.manifest';

export default defineModule({
  manifest: fileCabinetFolderDownloadManifest,
  status: 'experimental',
  catalogOrder: 50,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
