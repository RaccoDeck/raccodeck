import { defineModule } from '../../platform/contracts';
import { tabGroupingManifest } from './module.manifest';

export default defineModule({
  manifest: tabGroupingManifest,
  status: 'experimental',
  catalogOrder: 135,
  loaders: {
    background: () => import('./module.entry').then((module) => module.default),
  },
});
