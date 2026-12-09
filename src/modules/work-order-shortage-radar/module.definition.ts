import { defineModule } from '../../platform/contracts';
import { workOrderShortageRadarManifest } from './module.manifest';

export default defineModule({
  manifest: workOrderShortageRadarManifest, status: 'experimental', catalogOrder: 1001,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
