import { defineModule } from '../../platform/contracts';
import { editRecordHotkeyManifest } from './module.manifest';

export default defineModule({
  manifest: editRecordHotkeyManifest,
  status: 'experimental',
  catalogOrder: 90,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
