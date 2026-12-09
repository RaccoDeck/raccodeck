import { defineModule } from '../../platform/contracts';
import { savedSearchSplitViewManifest } from './module.manifest';

export default defineModule({
  manifest: savedSearchSplitViewManifest,
  status: 'absorbed',
  catalogOrder: 1115,
  absorbedBy: 'in-search-preview',
  loaders: {

  },
});
