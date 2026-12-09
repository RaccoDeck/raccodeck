import { defineModule } from '../../platform/contracts';
import { netsuitePreferencesTabManifest } from './module.manifest';

export default defineModule({
  manifest: netsuitePreferencesTabManifest,
  status: 'experimental',
  catalogOrder: 105,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
