import { defineModule } from '../../platform/contracts';
import { formulaHelperDocumenterManifest } from './module.manifest';

export default defineModule({
  manifest: formulaHelperDocumenterManifest,
  status: 'experimental',
  catalogOrder: 54,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
