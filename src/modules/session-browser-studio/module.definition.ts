import { defineModule } from '../../platform/contracts';
import { sessionBrowserStudioManifest } from './module.manifest';

export default defineModule({
  manifest: sessionBrowserStudioManifest,
  status: 'experimental',
  catalogOrder: 123,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
