import { defineModule } from '../../platform/contracts';
import { wfColouredTransitionsManifest } from './module.manifest';

export default defineModule({
  manifest: wfColouredTransitionsManifest,
  status: 'absorbed',
  catalogOrder: 1171,
  absorbedBy: 'workflow-field-finder',
  loaders: {

  },
});
