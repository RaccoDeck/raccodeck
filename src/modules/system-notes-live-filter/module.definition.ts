import { defineModule } from '../../platform/contracts';
import { systemNotesLiveFilterManifest } from './module.manifest';

export default defineModule({
  manifest: systemNotesLiveFilterManifest,
  status: 'experimental',
  catalogOrder: 14,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
