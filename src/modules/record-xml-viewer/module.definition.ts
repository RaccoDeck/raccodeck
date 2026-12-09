import { defineModule } from '../../platform/contracts';
import { recordXmlViewerManifest } from './module.manifest';

export default defineModule({
  manifest: recordXmlViewerManifest,
  status: 'experimental',
  catalogOrder: 153,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
