import { defineModule } from '../../platform/contracts';
import { dashboardPortletRefresherManifest } from './module.manifest';

export default defineModule({
  manifest: dashboardPortletRefresherManifest,
  status: 'experimental',
  catalogOrder: 109,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
