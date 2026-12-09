import { defineModule } from '../../platform/contracts';
import { jsonFieldInspectorManifest } from './module.manifest';

export default defineModule({
  manifest: jsonFieldInspectorManifest,
  status: 'experimental',
  catalogOrder: 74,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
