import { defineModule } from '../../platform/contracts';
import { quickLoadRecordManifest } from './module.manifest';

export default defineModule({
  manifest: quickLoadRecordManifest,
  status: 'absorbed',
  catalogOrder: 1090,
  absorbedBy: 'record-direct-navigator',
  loaders: {

  },
});
