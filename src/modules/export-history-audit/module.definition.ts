import { defineModule } from '../../platform/contracts';
import { exportHistoryAuditManifest } from './module.manifest';

export default defineModule({
  manifest: exportHistoryAuditManifest,
  status: 'experimental',
  catalogOrder: 18,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
