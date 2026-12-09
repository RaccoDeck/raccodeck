import { defineModule } from '../../platform/contracts';
import { workflowManifest } from './module.manifest';

export default defineModule({
  manifest: workflowManifest,
  status: 'absorbed',
  catalogOrder: 1172,
  absorbedBy: 'workflow-field-finder',
  loaders: {

  },
});
