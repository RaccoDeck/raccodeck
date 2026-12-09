import { defineModule } from '../../platform/contracts';
import { emailTemplateDocumenterManifest } from './module.manifest';

export default defineModule({
  manifest: emailTemplateDocumenterManifest,
  status: 'experimental',
  catalogOrder: 58,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
