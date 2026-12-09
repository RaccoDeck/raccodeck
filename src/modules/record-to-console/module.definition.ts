import { defineModule } from '../../platform/contracts';
import { recordToConsoleManifest } from './module.manifest';

export default defineModule({
  manifest: recordToConsoleManifest,
  status: 'absorbed',
  catalogOrder: 1100,
  absorbedBy: 'console-module-loader',
  loaders: {

  },
});
