import { defineModule } from '../../platform/contracts';
import { timesheetUtilisationHelperManifest } from './module.manifest';

export default defineModule({
  manifest: timesheetUtilisationHelperManifest,
  status: 'experimental',
  catalogOrder: 114,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
