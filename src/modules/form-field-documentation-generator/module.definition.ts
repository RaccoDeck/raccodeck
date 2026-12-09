import { defineModule } from '../../platform/contracts';
import { formFieldDocumentationGeneratorManifest } from './module.manifest';

export default defineModule({
  manifest: formFieldDocumentationGeneratorManifest,
  status: 'experimental',
  catalogOrder: 23,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
