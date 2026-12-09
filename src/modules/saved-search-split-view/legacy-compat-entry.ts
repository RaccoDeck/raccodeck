import type { FeatureEntry } from '../../core/feature-contract';
import lifecycleEntry from './lifecycle-entry';

const OWNER_ATTRIBUTE = 'data-nsp-saved-search-preview-owner';

/**
 * Compatibility entry kept while the legacy Saved Search id remains in the
 * catalog. The canonical owner mounts first, so an explicitly enabled legacy
 * toggle cannot add a second set of controls. With the canonical owner off,
 * the legacy feature remains fully usable during the P0 parity/UAT window.
 */
const entry: FeatureEntry = {
  onPageLoad(context) {
    const root = context.uiAdapter?.contentDocument ?? document;
    if (root.documentElement.getAttribute(OWNER_ATTRIBUTE) === 'in-search-preview') return;
    return lifecycleEntry.onPageLoad?.(context);
  },
  onDisable(context) {
    return lifecycleEntry.onDisable?.(context);
  },
};

export default entry;
