import { defineModule } from '../../platform/contracts';
import { timeEntryTextareaExpanderManifest } from './module.manifest';

export default defineModule({
  manifest: timeEntryTextareaExpanderManifest,
  status: 'experimental',
  catalogOrder: 113,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
