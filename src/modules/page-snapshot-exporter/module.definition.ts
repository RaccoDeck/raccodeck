import { defineModule } from '../../platform/contracts';
import { pageSnapshotExporterManifest } from './module.manifest';

export default defineModule({
  manifest: pageSnapshotExporterManifest,
  status: 'experimental',
  catalogOrder: 68,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
