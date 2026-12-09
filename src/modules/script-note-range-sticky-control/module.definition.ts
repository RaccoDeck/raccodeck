import { defineModule } from '../../platform/contracts';
import { scriptNoteRangeStickyControlManifest } from './module.manifest';

export default defineModule({
  manifest: scriptNoteRangeStickyControlManifest,
  status: 'experimental',
  catalogOrder: 97,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
