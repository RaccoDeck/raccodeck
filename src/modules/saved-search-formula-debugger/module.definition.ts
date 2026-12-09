import { defineModule } from '../../platform/contracts';
import { savedSearchFormulaDebuggerManifest } from './module.manifest';

export default defineModule({
  manifest: savedSearchFormulaDebuggerManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
