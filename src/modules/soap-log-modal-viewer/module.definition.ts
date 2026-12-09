import { defineModule } from '../../platform/contracts';
import { soapLogModalViewerManifest } from './module.manifest';

export default defineModule({
  manifest: soapLogModalViewerManifest,
  status: 'experimental',
  catalogOrder: 78,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
