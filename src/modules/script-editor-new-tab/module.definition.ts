import { defineModule } from '../../platform/contracts';
import { scriptEditorNewTabManifest } from './module.manifest';

export default defineModule({
  manifest: scriptEditorNewTabManifest,
  status: 'experimental',
  catalogOrder: 95,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
