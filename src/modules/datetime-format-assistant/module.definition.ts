import { defineModule } from '../../platform/contracts';
import { datetimeFormatAssistantManifest } from './module.manifest';

export default defineModule({
  manifest: datetimeFormatAssistantManifest,
  status: 'experimental',
  catalogOrder: 110,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
