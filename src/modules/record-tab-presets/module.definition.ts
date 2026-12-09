import { defineModule } from '../../platform/contracts';
import { recordTabPresetsManifest } from './module.manifest';

export default defineModule({
  manifest: recordTabPresetsManifest,
  status: 'experimental',
  catalogOrder: 19,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
