import { defineModule } from '../../platform/contracts';
import { colorThemeManifest } from './module.manifest';

export default defineModule({
  manifest: colorThemeManifest,
  status: 'experimental',
  catalogOrder: 111,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
