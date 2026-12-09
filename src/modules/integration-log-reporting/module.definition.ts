import { defineModule } from '../../platform/contracts';
import { integrationLogReportingManifest } from './module.manifest';
export default defineModule({ manifest: integrationLogReportingManifest, status: 'experimental', catalogOrder: 145, loaders: { content: () => import('./module.entry').then((m) => m.default) } });
