import { defineModule } from '../../platform/contracts';
import { searchFormulaAutocompleteManifest } from './module.manifest';

export default defineModule({
  manifest: searchFormulaAutocompleteManifest,
  status: 'experimental',
  catalogOrder: 142,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
