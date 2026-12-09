import { defineModule } from '../../platform/contracts';
import { reportColumnResizeHelperManifest } from './module.manifest';

export default defineModule({
  manifest: reportColumnResizeHelperManifest,
  status: 'experimental',
  catalogOrder: 103,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
