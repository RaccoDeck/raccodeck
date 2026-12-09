import { defineModule } from '../../platform/contracts';
import { fixedSublistColumnsManifest } from './module.manifest';

export default defineModule({
  manifest: fixedSublistColumnsManifest,
  status: 'experimental',
  catalogOrder: 148,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
