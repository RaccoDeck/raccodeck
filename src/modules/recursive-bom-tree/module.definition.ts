import { defineModule } from '../../platform/contracts';
import { recursiveBomTreeManifest } from './module.manifest';

export default defineModule({
  manifest: recursiveBomTreeManifest,
  status: 'experimental',
  catalogOrder: 143,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
