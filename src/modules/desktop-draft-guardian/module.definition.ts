import { defineModule } from '../../platform/contracts';
import { desktopDraftGuardianManifest } from './module.manifest';

export default defineModule({
  manifest: desktopDraftGuardianManifest, status: 'experimental', catalogOrder: 1002,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
