import { defineModule } from '../../platform/contracts';
import { erdSchemaVisualizerManifest } from './module.manifest';

export default defineModule({
  manifest: erdSchemaVisualizerManifest,
  status: 'experimental',
  catalogOrder: 61,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
