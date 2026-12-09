import { defineModule } from '../../platform/contracts';
import { relatedRecordsTreeLiteManifest } from './module.manifest';

export default defineModule({
  manifest: relatedRecordsTreeLiteManifest,
  status: 'experimental',
  catalogOrder: 10,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
