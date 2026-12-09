import { defineModule } from '../../platform/contracts';
import { searchResultColumnInspectorManifest } from './module.manifest';

export default defineModule({
  manifest: searchResultColumnInspectorManifest,
  status: 'experimental',
  catalogOrder: 83,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
