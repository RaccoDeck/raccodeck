import { defineLifecycle, type FeatureContext } from '../../platform/contracts';
import { createNativeStyleBridge, type NativeMarkerLease, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import { NEXT_COMPACT_DENSITY_ID, sameNextDensityTarget, watchNextDensityTarget, type NextDensityTarget } from '../../core/netsuite/next-density-target';

export const nextDensityCss = `
oj-form-layout[data-nsp-next-compact-density][data-nsp-next-compact-density=""] {
  --oj-form-layout-margin-bottom: 6px;
  --oj-form-layout-top-edge-label-to-value-padding: 4px;
}
td.oj-table-data-cell[data-nsp-next-compact-density][data-nsp-next-compact-density=""] {
  padding-top: 4px !important;
  padding-bottom: 4px !important;
}
div.uir-field-wrapper[data-nsp-next-compact-density][data-nsp-next-compact-density=""] {
  margin-bottom: 4px !important;
}
`;

/** Each page scope owns exactly one bridge and its current native targets. */
export function installNextCompactDensity(context: FeatureContext): () => void {
  let bridge: NativeStyleBridge | undefined;
  let activeTarget: NextDensityTarget | undefined;
  const markers = new Map<HTMLElement, NativeMarkerLease>();
  let disposed = false;
  const clear = () => {
    markers.clear();
    const previous = bridge;
    bridge = undefined;
    activeTarget = undefined;
    previous?.destroy();
  };
  const refresh = (target?: NextDensityTarget) => {
    if (disposed) return;
    if (!target) {
      clear();
      context.reportState?.('not-applicable', 'anchor-unavailable');
      return;
    }
    if (!activeTarget || !sameNextDensityTarget(activeTarget, target)) {
      clear();
      activeTarget = target;
      bridge = createNativeStyleBridge({ moduleId: NEXT_COMPACT_DENSITY_ID, document: target.document, css: nextDensityCss });
    }
    const wanted = new Set([...target.forms, ...target.cells, ...target.fields]);
    for (const [element, lease] of markers) {
      if (wanted.has(element)) continue;
      markers.delete(element);
      lease.release();
    }
    for (const element of wanted) {
      if (markers.has(element)) continue;
      const lease = bridge!.acquireMarker(element);
      if (lease) markers.set(element, lease);
    }
    context.reportState?.(markers.size ? 'running' : 'not-applicable', markers.size ? undefined : 'anchor-unavailable');
  };
  let stop: (() => void) | undefined;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    context.scope?.signal.removeEventListener('abort', dispose);
    try { stop?.(); } finally { clear(); }
  };
  try {
    context.scope?.signal.addEventListener('abort', dispose, { once: true });
    stop = watchNextDensityTarget(context, target => {
      try { refresh(target); } catch (error) { clear(); throw error; }
    });
  } catch (error) { dispose(); throw error; }
  return dispose;
}

export default defineLifecycle({ page: installNextCompactDensity });
