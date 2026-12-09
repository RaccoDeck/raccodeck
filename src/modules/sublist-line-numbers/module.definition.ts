import { defineModule } from '../../platform/contracts';
import { sublistLineNumbersManifest } from './module.manifest';

export default defineModule({
  manifest: sublistLineNumbersManifest,
  status: 'experimental',
  catalogOrder: 43,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
