import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearFeatureRuntimeState, getFeatureRuntimeSnapshot, reportFeatureState, subscribeFeatureRuntimeState } from '../src/platform/runtime/feature-state';

afterEach(clearFeatureRuntimeState);
describe('effective feature diagnostics', () => {
  it('distinguishes stored intent from applicability and errors', () => {
    reportFeatureState('feature-a', true, 'not-applicable', 'anchor-unavailable');
    reportFeatureState('feature-b', false, 'disabled', 'preference-disabled');
    expect(getFeatureRuntimeSnapshot().features).toMatchObject([
      { featureId: 'feature-a', requestedEnabled: true, state: 'not-applicable', reason: 'anchor-unavailable' },
      { featureId: 'feature-b', requestedEnabled: false, state: 'disabled' },
    ]);
  });
  it('exports only safe diagnostic fields and ignores invalid identities', () => {
    reportFeatureState('https://account.netsuite.com/record?id=123', true, 'running');
    reportFeatureState('feature-a', true, 'error', 'page-failed');
    expect(getFeatureRuntimeSnapshot().features).toHaveLength(1);
    expect(Object.keys(getFeatureRuntimeSnapshot().features[0]).sort()).toEqual(['featureId', 'reason', 'requestedEnabled', 'state', 'updatedAt']);
  });
  it('deduplicates updates, isolates broken observers and unsubscribes', () => {
    const listener = vi.fn();
    const stopBad = subscribeFeatureRuntimeState(() => { throw new Error('unrelated consumer'); });
    const stop = subscribeFeatureRuntimeState(listener);
    reportFeatureState('feature-a', true, 'starting');
    reportFeatureState('feature-a', true, 'starting');
    expect(listener).toHaveBeenCalledTimes(1);
    stop(); stopBad();
    reportFeatureState('feature-a', true, 'running');
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
