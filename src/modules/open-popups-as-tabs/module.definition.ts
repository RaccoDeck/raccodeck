import { defineModule } from '../../platform/contracts';
import { openPopupsAsTabsManifest } from './module.manifest';

export default defineModule({
  manifest: openPopupsAsTabsManifest,
  status: 'experimental',
  catalogOrder: 155,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
