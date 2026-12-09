import { defineModule } from '../../platform/contracts';
import { nativeCodeEditorManifest } from './module.manifest';

export default defineModule({
  manifest: nativeCodeEditorManifest,
  status: 'experimental',
  catalogOrder: 30,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
