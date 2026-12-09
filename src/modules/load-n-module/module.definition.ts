import { defineModule } from '../../platform/contracts';
import { loadNModuleManifest } from './module.manifest';

export default defineModule({
  manifest: loadNModuleManifest,
  status: 'absorbed',
  catalogOrder: 1072,
  absorbedBy: 'console-module-loader',
  loaders: {

  },
});
