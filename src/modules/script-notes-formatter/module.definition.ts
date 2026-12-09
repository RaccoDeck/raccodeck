import { defineModule } from '../../platform/contracts';
import { scriptNotesFormatterManifest } from './module.manifest';

export default defineModule({
  manifest: scriptNotesFormatterManifest,
  status: 'experimental',
  catalogOrder: 98,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
