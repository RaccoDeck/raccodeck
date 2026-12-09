import { defineModule } from '../../platform/contracts';
import { recordInspectorManifest } from './module.manifest';

export default defineModule({
  manifest: recordInspectorManifest,
  status: 'experimental',
  catalogOrder: 5,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
