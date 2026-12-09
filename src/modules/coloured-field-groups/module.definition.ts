import { defineModule } from '../../platform/contracts';
import { colouredFieldGroupsManifest } from './module.manifest';

export default defineModule({
  manifest: colouredFieldGroupsManifest,
  status: 'absorbed',
  catalogOrder: 1021,
  absorbedBy: 'fixed-sublist-headers',
  loaders: {

  },
});
