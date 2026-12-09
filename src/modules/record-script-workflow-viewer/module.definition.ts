import { defineModule } from '../../platform/contracts';
import { recordScriptWorkflowViewerManifest } from './module.manifest';

export default defineModule({
  manifest: recordScriptWorkflowViewerManifest,
  status: 'experimental',
  catalogOrder: 8,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
