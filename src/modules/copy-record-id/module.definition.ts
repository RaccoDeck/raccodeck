import { defineModule } from '../../platform/contracts';
import { copyRecordIdManifest } from './module.manifest';

export default defineModule({
  manifest: copyRecordIdManifest,
  status: 'experimental',
  catalogOrder: 152,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
