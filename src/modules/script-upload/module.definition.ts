import { defineModule } from '../../platform/contracts';
import { scriptUploadManifest } from './module.manifest';

export default defineModule({
  manifest: scriptUploadManifest,
  status: 'absorbed',
  catalogOrder: 1132,
  absorbedBy: 'script-file-lab',
  loaders: {

  },
});
