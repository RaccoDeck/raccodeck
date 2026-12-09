import { defineModule } from '../../platform/contracts';
import { contextualActionsToolbarManifest } from './module.manifest';

export default defineModule({
  manifest: contextualActionsToolbarManifest,
  status: 'experimental',
  catalogOrder: 119,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
