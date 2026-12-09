import { defineModule } from '../../platform/contracts';
import { suitescriptContentSearchManifest } from './module.manifest';

export default defineModule({
  manifest: suitescriptContentSearchManifest,
  status: 'experimental',
  catalogOrder: 70,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
    background: () => import('./background.entry').then((module) => module.default),
  },
});
