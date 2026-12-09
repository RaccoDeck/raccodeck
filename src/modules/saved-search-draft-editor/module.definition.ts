import { defineModule } from '../../platform/contracts';
import { savedSearchDraftEditorManifest } from './module.manifest';

export default defineModule({
  manifest: savedSearchDraftEditorManifest, status: 'experimental', catalogOrder: 4.1,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
