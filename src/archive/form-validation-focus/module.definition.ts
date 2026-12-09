import { defineModule } from '../../platform/contracts';
import { formValidationFocusManifest } from './module.manifest';

export default defineModule({
  manifest: formValidationFocusManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
