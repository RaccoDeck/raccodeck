import { defineModule } from '../../platform/contracts';
import { workflowSearcherManifest } from './module.manifest';

export default defineModule({
  manifest: workflowSearcherManifest,
  status: 'absorbed',
  catalogOrder: 1176,
  absorbedBy: 'workflow-field-finder',
  loaders: {

  },
});
