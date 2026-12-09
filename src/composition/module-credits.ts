import { moduleCatalog } from './module-catalog';
import { createFeatureCreditRegistry, moduleCatalogToGovernanceInputs } from '../platform/governance';
import { SOURCE_CREDIT_PROFILES } from '../core/source-credit-profiles';

/** UI/tooling composition only: never imported by content/background startup. */
export const moduleCreditRegistry = createFeatureCreditRegistry({
  ...moduleCatalogToGovernanceInputs(moduleCatalog), sourceProfiles: SOURCE_CREDIT_PROFILES,
});
