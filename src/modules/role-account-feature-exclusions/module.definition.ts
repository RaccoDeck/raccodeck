import { defineModule } from '../../platform/contracts';
import { roleAccountFeatureExclusionsManifest } from './module.manifest';

export default defineModule({
  manifest: roleAccountFeatureExclusionsManifest,
  status: 'experimental',
  catalogOrder: 13,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
