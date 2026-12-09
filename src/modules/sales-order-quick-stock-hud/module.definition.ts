import { defineModule } from '../../platform/contracts';
import { salesOrderQuickStockHudManifest } from './module.manifest';

export default defineModule({
  manifest: salesOrderQuickStockHudManifest, status: 'experimental', catalogOrder: 1003,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
