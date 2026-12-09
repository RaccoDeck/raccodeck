import { defineModule } from '../../platform/contracts';
import { csvTemplateGeneratorManifest } from './module.manifest';

export default defineModule({
  manifest: csvTemplateGeneratorManifest,
  status: 'experimental',
  catalogOrder: 149,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
