import { defineModule } from '../../platform/contracts';
import { fieldIdOverlayManifest } from './module.manifest';

export default defineModule({
  manifest: fieldIdOverlayManifest,
  status: 'experimental',
  catalogOrder: 2,
  settings: {
    version: 2,
    migrations: [
      {
        fromVersion: 0,
        toVersion: 1,
        operations: [{ type: 'set-default', key: 'visibility' }],
      },
      {
        fromVersion: 1,
        toVersion: 2,
        operations: [{ type: 'set-default', key: 'copyFormat' }],
      },
    ],
  },
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
