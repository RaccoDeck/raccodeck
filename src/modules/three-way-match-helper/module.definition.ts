import { defineModule } from '../../platform/contracts';
import { threeWayMatchHelperManifest } from './module.manifest';

export default defineModule({
  manifest: threeWayMatchHelperManifest, status: 'experimental', catalogOrder: 1004,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
