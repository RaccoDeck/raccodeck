import { defineModule } from '../../platform/contracts';
import { activeScriptsHudManifest } from './module.manifest';

export default defineModule({
  manifest: activeScriptsHudManifest,
  status: 'experimental',
  catalogOrder: 196,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
