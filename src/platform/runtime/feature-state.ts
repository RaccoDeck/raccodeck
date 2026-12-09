export type EffectiveFeatureState = 'disabled' | 'not-applicable' | 'ready' | 'starting' | 'running' | 'blocked' | 'error';
export type FeatureStateReason = 'preference-disabled' | 'dependency-disabled' | 'excluded-by-policy' | 'route-unmatched' | 'frame-unavailable' | 'ui-unavailable' | 'browser-unavailable' | 'anchor-unavailable' | 'permission-missing' | 'awaiting-action' | 'load-failed' | 'enable-failed' | 'page-failed' | 'action-failed' | 'runtime-disposed';
export interface FeatureRuntimeState {
  featureId: string;
  requestedEnabled: boolean;
  state: EffectiveFeatureState;
  reason?: FeatureStateReason;
  updatedAt: number;
}

const states = new Map<string, Readonly<FeatureRuntimeState>>();
const listeners = new Set<() => void>();
let revision = 0;

export function reportFeatureState(featureId: string, requestedEnabled: boolean, state: EffectiveFeatureState, reason?: FeatureStateReason): void {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(featureId)) return;
  const previous = states.get(featureId);
  if (previous?.requestedEnabled === requestedEnabled && previous.state === state && previous.reason === reason) return;
  states.set(featureId, Object.freeze({ featureId, requestedEnabled, state, reason, updatedAt: Date.now() }));
  revision += 1;
  for (const listener of listeners) { try { listener(); } catch { /* A diagnostic consumer cannot break feature execution. */ } }
}

/** Allowlisted local diagnostics: never include URLs, fields, exception text or account data. */
export function getFeatureRuntimeSnapshot() {
  return { schemaVersion: 1 as const, revision, features: [...states.values()].sort((a, b) => a.featureId.localeCompare(b.featureId)) };
}
export function subscribeFeatureRuntimeState(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function clearFeatureRuntimeState(): void {
  states.clear(); revision += 1;
  for (const listener of listeners) { try { listener(); } catch { /* Isolated diagnostic consumer. */ } }
}
