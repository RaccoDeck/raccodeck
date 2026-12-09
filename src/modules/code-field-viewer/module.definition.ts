import { defineModule } from '../../platform/contracts';
import { codeFieldViewerManifest } from './module.manifest';

export default defineModule({
  manifest: codeFieldViewerManifest,
  status: 'experimental',
  catalogOrder: 31,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
