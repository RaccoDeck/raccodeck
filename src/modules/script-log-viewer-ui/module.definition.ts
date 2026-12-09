import { defineModule } from '../../platform/contracts';
import { scriptLogViewerUiManifest } from './module.manifest';

export default defineModule({
  manifest: scriptLogViewerUiManifest,
  status: 'experimental',
  catalogOrder: 131,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
