import { defineModule } from '../../platform/contracts';
import { suiteQlSchemaExplorerLiteManifest } from './module.manifest';

export default defineModule({
  manifest: suiteQlSchemaExplorerLiteManifest,
  status: 'experimental',
  catalogOrder: 86,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
