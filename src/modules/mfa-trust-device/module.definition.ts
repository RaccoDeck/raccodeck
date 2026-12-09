import { defineModule } from '../../platform/contracts';
import { mfaTrustDeviceManifest } from './module.manifest';

export default defineModule({
  manifest: mfaTrustDeviceManifest,
  status: 'experimental',
  catalogOrder: 125,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
