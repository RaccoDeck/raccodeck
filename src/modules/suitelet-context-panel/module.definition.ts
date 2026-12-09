import { defineModule } from '../../platform/contracts';
import { suiteletContextPanelManifest } from './module.manifest';

export default defineModule({
  manifest: suiteletContextPanelManifest,
  status: 'experimental',
  catalogOrder: 32,
  loaders: {
    content: () => import('./module.entry').then((module) => module.default),
  },
});
