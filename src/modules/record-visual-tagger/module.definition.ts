import { defineModule } from '../../platform/contracts';
import { recordVisualTaggerManifest } from './module.manifest';

export default defineModule({
  manifest: recordVisualTaggerManifest,
  status: 'experimental',
  catalogOrder: 20,
  settings: {
    version: 1,
    migrations: [{
      fromVersion: 0,
      toVersion: 1,
      operations: [{ type: 'set-default', key: 'enableBuiltinRules' }],
    }],
  },
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
