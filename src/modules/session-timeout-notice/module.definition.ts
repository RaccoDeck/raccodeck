import { defineModule } from '../../platform/contracts';
import { sessionTimeoutNoticeManifest } from './module.manifest';

export default defineModule({
  manifest: sessionTimeoutNoticeManifest,
  status: 'experimental',
  catalogOrder: 126,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
