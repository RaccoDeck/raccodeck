import { defineModule } from '../../platform/contracts';
import { fileCabinetDragDropManifest } from './module.manifest';

export default defineModule({
  manifest: fileCabinetDragDropManifest,
  status: 'experimental',
  catalogOrder: 51,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
