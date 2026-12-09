import { defineModule } from '../../platform/contracts';
import { excelExportStylerManifest } from './module.manifest';

export default defineModule({
  manifest: excelExportStylerManifest,
  status: 'experimental',
  catalogOrder: 151,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
