import { defineModule } from '../../platform/contracts';
import { customRecordListEnhancerManifest } from './module.manifest';

export default defineModule({
  manifest: customRecordListEnhancerManifest,
  status: 'experimental',
  catalogOrder: 100,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
