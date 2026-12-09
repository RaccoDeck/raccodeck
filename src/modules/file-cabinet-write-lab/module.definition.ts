import { defineModule } from '../../platform/contracts';
import { fileCabinetWriteLabManifest } from './module.manifest';

export default defineModule({
  manifest: fileCabinetWriteLabManifest,
  status: 'experimental',
  catalogOrder: 47,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
