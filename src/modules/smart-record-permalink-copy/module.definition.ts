import { defineModule } from '../../platform/contracts';
import { smartRecordPermalinkCopyManifest } from './module.manifest';

export default defineModule({
  manifest: smartRecordPermalinkCopyManifest,
  status: 'experimental',
  catalogOrder: 190,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
