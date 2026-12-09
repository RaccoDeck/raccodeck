import { defineModule } from '../../platform/contracts';
import { printTemplateOpenHelperManifest } from './module.manifest';

export default defineModule({
  manifest: printTemplateOpenHelperManifest,
  status: 'experimental',
  catalogOrder: 101,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
