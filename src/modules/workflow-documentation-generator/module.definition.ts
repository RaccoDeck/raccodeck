import { defineModule } from '../../platform/contracts';
import { workflowDocumentationGeneratorManifest } from './module.manifest';

export default defineModule({
  manifest: workflowDocumentationGeneratorManifest,
  status: 'experimental',
  catalogOrder: 26,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
