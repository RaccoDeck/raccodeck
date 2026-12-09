import { defineModule } from '../../platform/contracts';
import { recordEditorPowerModeManifest } from './module.manifest';

export default defineModule({
  manifest: recordEditorPowerModeManifest,
  status: 'experimental',
  catalogOrder: 6,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
