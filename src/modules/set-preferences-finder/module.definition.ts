import { defineModule } from '../../platform/contracts';
import { setPreferencesFinderManifest } from './module.manifest';

export default defineModule({
  manifest: setPreferencesFinderManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
