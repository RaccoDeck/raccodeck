import type { LifecycleScope } from '../lifecycle-scope';
import { applyOverlayLayer, OVERLAY_LAYER } from './overlay-layer-manager';

export interface TableHeaderTracking {
  /** Replace the explicitly owned tables after a panel redraw. No DOM discovery. */
  setTables(tables: readonly HTMLTableElement[]): void;
  /** Measure immediately, before restoring focus with preventScroll after a redraw. */
  refresh(): void;
}

interface SavedProperty {
  value: string;
  priority: string;
}

interface TrackedHeader {
  table: HTMLTableElement;
  head: HTMLTableSectionElement;
  position: SavedProperty;
  transform: SavedProperty;
  baseTransform: string;
  offset: number;
  releaseLayer: () => void;
}

function saveProperty(style: CSSStyleDeclaration, name: string): SavedProperty {
  return { value: style.getPropertyValue(name), priority: style.getPropertyPriority(name) };
}

function restoreProperty(style: CSSStyleDeclaration, name: string, saved: SavedProperty): void {
  if (saved.value) style.setProperty(name, saved.value, saved.priority);
  else style.removeProperty(name);
}

/**
 * Keep the real table header at the top of an outer vertical scrollport, even
 * when a full-height horizontal scroller sits between the table and viewport.
 * The header retains its original table sizing, buttons, focus and semantics;
 * it is pushed out at its table's bottom instead of overlaying the next table.
 *
 * Callers own opaque header-cell styling and explicitly refresh after layout
 * changes not reflected in element sizes. This helper never scrolls, clones
 * content, observes the document, or changes the native page. Use a separate
 * controller per viewport and register each table with one owner only.
 */
export function installTableHeaderTracking(viewport: HTMLElement, scope: LifecycleScope): TableHeaderTracking {
  const view = viewport.ownerDocument.defaultView;
  const headers = new Map<HTMLTableElement, TrackedHeader>();
  let disposed = scope.signal.aborted;
  let frame: number | undefined;
  let observer: ResizeObserver | undefined;

  const release = (entry: TrackedHeader): void => {
    observer?.unobserve(entry.table);
    observer?.unobserve(entry.head);
    restoreProperty(entry.head.style, 'position', entry.position);
    restoreProperty(entry.head.style, 'transform', entry.transform);
    entry.releaseLayer();
    headers.delete(entry.table);
  };

  const cancelFrame = (): void => {
    if (frame !== undefined) view?.cancelAnimationFrame(frame);
    frame = undefined;
  };

  const measureAndPaint = (): void => {
    if (disposed || scope.signal.aborted || !view) return;
    const viewportRect = viewport.getBoundingClientRect();
    const viewportTop = viewportRect.top + viewport.clientTop;
    const visible = viewport.isConnected && viewportRect.height > 0 && viewportRect.width > 0;
    const retired: TrackedHeader[] = [];
    // Finish all geometry reads before any header styles are written.
    const measurements: Array<{ entry: TrackedHeader; offset: number }> = [];
    for (const entry of headers.values()) {
      if (!viewport.contains(entry.table) || entry.table.tHead !== entry.head) {
        retired.push(entry);
        continue;
      }
      const tableRect = entry.table.getBoundingClientRect();
      const headRect = entry.head.getBoundingClientRect();
      const naturalTop = headRect.top - entry.offset;
      const limit = Math.max(0, tableRect.bottom - naturalTop - headRect.height);
      const offset = visible && tableRect.height > 0 && headRect.height > 0 && headRect.width > 0
        ? Math.min(limit, Math.max(0, viewportTop - naturalTop)) : 0;
      measurements.push({ entry, offset: Number.isFinite(offset) ? offset : 0 });
    }
    for (const entry of retired) release(entry);
    for (const { entry, offset } of measurements) {
      if (offset === entry.offset) continue;
      entry.offset = offset;
      if (offset === 0) restoreProperty(entry.head.style, 'transform', entry.transform);
      else entry.head.style.setProperty('transform', `translateY(${offset}px)${entry.baseTransform ? ' ' + entry.baseTransform : ''}`);
    }
  };

  const refresh = (): void => {
    cancelFrame();
    measureAndPaint();
  };

  const schedule = (): void => {
    if (disposed || scope.signal.aborted || !view || frame !== undefined) return;
    frame = view.requestAnimationFrame(() => {
      frame = undefined;
      measureAndPaint();
    });
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    cancelFrame();
    viewport.removeEventListener('scroll', schedule);
    view?.removeEventListener('resize', schedule);
    observer?.disconnect();
    for (const entry of [...headers.values()]) release(entry);
    scope.signal.removeEventListener('abort', dispose);
  };

  const setTables = (tables: readonly HTMLTableElement[]): void => {
    if (disposed || scope.signal.aborted || !view) return;
    const next = new Set(tables.filter((table) => table.ownerDocument === viewport.ownerDocument && viewport.contains(table) && table.tHead));
    for (const entry of [...headers.values()]) {
      if (!next.has(entry.table) || entry.table.tHead !== entry.head) release(entry);
    }
    for (const table of next) {
      if (headers.has(table)) continue;
      const head = table.tHead!;
      const baseTransform = view.getComputedStyle(head).transform;
      const entry: TrackedHeader = {
        table, head,
        position: saveProperty(head.style, 'position'),
        transform: saveProperty(head.style, 'transform'),
        baseTransform: baseTransform && baseTransform !== 'none' ? baseTransform : '',
        offset: 0,
        releaseLayer: applyOverlayLayer(head, OVERLAY_LAYER.sticky),
      };
      head.style.setProperty('position', 'relative');
      headers.set(table, entry);
      observer?.observe(table);
      observer?.observe(head);
    }
    refresh();
  };

  if (!disposed && view) {
    if (typeof view.ResizeObserver === 'function') {
      observer = new view.ResizeObserver(schedule);
      observer.observe(viewport);
    }
    viewport.addEventListener('scroll', schedule, { passive: true });
    view.addEventListener('resize', schedule, { passive: true });
    // Abort synchronously: LifecycleScope's other disposers may await private work.
    scope.signal.addEventListener('abort', dispose, { once: true });
    scope.add(dispose);
  }
  return { setTables, refresh };
}
