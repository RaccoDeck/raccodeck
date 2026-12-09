import { defineModule } from '../../platform/contracts';
import { jsonPrettyViewerManifest } from './module.manifest';

export default defineModule({
  manifest: jsonPrettyViewerManifest,
  status: 'experimental',
  catalogOrder: 91,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
