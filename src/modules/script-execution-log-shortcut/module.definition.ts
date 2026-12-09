import { defineModule } from '../../platform/contracts';
import { scriptExecutionLogShortcutManifest } from './module.manifest';

export default defineModule({
  manifest: scriptExecutionLogShortcutManifest,
  status: 'experimental',
  catalogOrder: 92,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
