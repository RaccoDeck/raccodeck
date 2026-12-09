import { defineModule } from '../../platform/contracts';
import { fieldOptionInspectorManifest } from './module.manifest';

export default defineModule({
  manifest: fieldOptionInspectorManifest,
  status: 'experimental',
  catalogOrder: 4,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
