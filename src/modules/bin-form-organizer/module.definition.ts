import { defineModule } from '../../platform/contracts';
import { binFormOrganizerManifest } from './module.manifest';

export default defineModule({
  manifest: binFormOrganizerManifest,
  status: 'experimental',
  catalogOrder: 108,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
