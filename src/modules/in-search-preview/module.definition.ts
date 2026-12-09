import { defineModule } from '../../platform/contracts';
import { inSearchPreviewManifest } from './module.manifest';

export default defineModule({
  manifest: inSearchPreviewManifest,
  status: 'experimental',
  catalogOrder: 1,
  settings: {
    version: 1,
    migrations: [
      {
        fromVersion: 0,
        toVersion: 1,
        operations: [
          { type: 'set-default', key: 'previewMode' },
        ],
      },
    ],
  },
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
