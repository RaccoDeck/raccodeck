import { defineModule } from '../../platform/contracts';
import { systemNotesExporterManifest } from './module.manifest';

export default defineModule({
  manifest: systemNotesExporterManifest,
  status: 'experimental',
  catalogOrder: 15,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
