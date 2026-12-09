import { defineModule } from '../../platform/contracts';
import { scriptAutoNameManifest } from './module.manifest';

export default defineModule({
  manifest: scriptAutoNameManifest,
  status: 'experimental',
  catalogOrder: 93,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
