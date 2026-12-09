import { defineModule } from '../../platform/contracts';
import { fileCabinetEditorLayoutManifest } from './module.manifest';

export default defineModule({
  manifest: fileCabinetEditorLayoutManifest,
  status: 'experimental',
  catalogOrder: 49,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
