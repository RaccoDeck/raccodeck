import { defineModule } from '../../platform/contracts';
import { globalShortcutsManagerManifest } from './module.manifest';

export default defineModule({
  manifest: globalShortcutsManagerManifest,
  status: 'experimental',
  catalogOrder: 66,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
