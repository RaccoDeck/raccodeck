import { defineModule } from '../../platform/contracts';
import { popupWindowAutoResizerManifest } from './module.manifest';

export default defineModule({
  manifest: popupWindowAutoResizerManifest,
  status: 'experimental',
  catalogOrder: 154,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
