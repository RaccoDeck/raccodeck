import { defineModule } from '../../platform/contracts';
import { savedSearchTemplatesManifest } from './module.manifest';

export default defineModule({
  manifest: savedSearchTemplatesManifest,
  status: 'absorbed',
  catalogOrder: 1117,
  absorbedBy: 'saved-search-exporter',
  loaders: {

  },
});
