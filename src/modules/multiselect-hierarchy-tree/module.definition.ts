import { defineModule } from '../../platform/contracts';
import { multiselectHierarchyTreeManifest } from './module.manifest';

export default defineModule({
  manifest: multiselectHierarchyTreeManifest, status: 'experimental', catalogOrder: 1000,
  loaders: { content: () => import('./module.entry').then((module) => module.default) },
});
