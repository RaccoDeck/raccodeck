import { defineModule } from '../../platform/contracts';
import { workflowPanelResizerManifest } from './module.manifest';

export default defineModule({
  manifest: workflowPanelResizerManifest,
  status: 'experimental',
  catalogOrder: 104,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
