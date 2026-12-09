import type { FeatureContext } from './feature-contract';
import { getFeaturePreferencesSnapshot } from './storage/feature-toggles';
import { NEXT_COMPACT_DENSITY_ID, resolveNextDensityTarget, sameNextDensityTarget, watchNextDensityTarget } from './netsuite/next-density-target';

let pending: Promise<boolean> | undefined;
const listeners = new Set<() => void>();
function notify(): void { for (const listener of listeners) listener(); }

export function subscribeNextDensityCommand(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function isNextDensityCommandPending(): boolean { return Boolean(pending); }

/** Strict read: a storage failure must not be displayed as the default-off state. */
export async function readNextDensityEnabled(): Promise<boolean> {
  return (await getFeaturePreferencesSnapshot()).toggles[NEXT_COMPACT_DENSITY_ID] === true;
}

/** One in-flight command per content runtime, shared by palette and toolbar. */
export function toggleNextCompactDensity(context: FeatureContext): Promise<boolean> {
  const target = resolveNextDensityTarget(context);
  if (!target) return Promise.reject(new Error('Next density is unavailable on this page.'));
  if (pending) return pending;
  let retired = false;
  let stopWatching: (() => void) | undefined;
  const assertCurrent = () => {
    if (retired || !sameNextDensityTarget(target, resolveNextDensityTarget(context))) {
      throw new Error('Next density target changed.');
    }
  };
  pending = (async () => {
    stopWatching = watchNextDensityTarget(context, current => {
      if (!sameNextDensityTarget(target, current)) retired = true;
    });
    const { setFeatureEnabled } = await import('./feature-activation-service');
    const enabled = !(await readNextDensityEnabled());
    assertCurrent();
    const result = await setFeatureEnabled(NEXT_COMPACT_DENSITY_ID, enabled, { beforeCommit: assertCurrent });
    if (result.status === 'cancelled' || (await readNextDensityEnabled()) !== enabled) {
      throw new Error('Next density preference was not confirmed.');
    }
    return enabled;
  })().finally(() => {
    try { stopWatching?.(); } finally { pending = undefined; notify(); }
  });
  notify();
  return pending;
}
