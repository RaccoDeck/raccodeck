import { defineModule } from '../../platform/contracts';
import { textEnhanceToolbarDetacherManifest } from './module.manifest';

export default defineModule({
  manifest: textEnhanceToolbarDetacherManifest,
  status: 'experimental',
  catalogOrder: 112,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
