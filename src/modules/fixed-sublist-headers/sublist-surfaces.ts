import type { FeatureContext } from '../../core/feature-contract';
import type { NativeStyleBridge, NativeMarkerLease, NativePropertyLease } from '../../core/ui-kit/native-style-bridge';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { correctNativeSurfaceContrast, nativeContrastRatio } from '../../core/ui-kit/native-surface-contrast';
import { installSublistPopupCoexistence } from './sublist-popup-coexistence';
import { registerOwnedAppearance } from '../../core/ui-kit/owned-appearance-coordination';

export const SUBLIST_SURFACE_VARIABLE = '--nsp-fixed-sublist-surface';
export const SUBLIST_PAINT_SAMPLING_ATTRIBUTE = 'data-nsp-fixed-sublist-paint-sampling';
export const SUBLIST_SURFACE_CSS = `
@layer nsp-fixed-sublist-surfaces {
  body[data-nsp-fixed-sublist-headers]:not([data-nsp-fixed-sublist-paint-sampling]) [data-nsp-fixed-sublist-headers=""] {
    background-color: var(--nsp-fixed-sublist-surface) !important;
  }
}`;
type Rgba = readonly [number, number, number, number];
function readColor(value: string): Rgba | undefined {
  if (value === 'transparent') return [0, 0, 0, 0];
  const hex = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (hex) {
    const digits = hex[1].length <= 4 ? [...hex[1]].map(digit => digit + digit).join('') : hex[1];
    return [Number.parseInt(digits.slice(0, 2), 16), Number.parseInt(digits.slice(2, 4), 16), Number.parseInt(digits.slice(4, 6), 16), digits.length === 8 ? Number.parseInt(digits.slice(6), 16) / 255 : 1];
  }
  const match = value.trim().match(/^rgba?\(([^)]+)\)$/i);
  if (!match) return undefined;
  const parts = match[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length !== 3 && parts.length !== 4) return undefined;
  const values = parts.map((part, index) => part.endsWith('%') ? Number.parseFloat(part) * (index === 3 ? .01 : 2.55) : Number(part));
  if (values.some((value, index) => !Number.isFinite(value) || value < 0 || value > (index === 3 ? 1 : 255))) return undefined;
  return [values[0], values[1], values[2], values[3] ?? 1];
}
function columnSpan(column: Element): number | undefined {
  const raw = column.getAttribute('span');
  if (raw === null) return 1;
  if (!/^\d+$/.test(raw.trim())) return undefined;
  const span = Number(raw);
  return Number.isInteger(span) && span >= 1 && span <= 1000 ? span : undefined;
}
function tablePaintLayers(cell: HTMLElement): HTMLElement[] | undefined {
  if (!cell.matches('td, th')) return undefined;
  const row = cell.parentElement, table = cell.closest('table');
  if (!row || !table) return undefined;
  const layers: HTMLElement[] = [cell, row];
  if (row.parentElement && row.parentElement !== table) layers.push(row.parentElement);
  const columns = Array.from(table.children).filter(node => node.matches('col, colgroup'));
  if (columns.length) {
    // Complex spanning cannot be inferred from a DOM ancestor walk.
    if (Array.from(table.querySelectorAll('td,th')).some(node => Number(node.getAttribute('colspan') ?? 1) !== 1 || Number(node.getAttribute('rowspan') ?? 1) !== 1)) return undefined;
    const index = Array.from(row.children).indexOf(cell);
    const paints: HTMLElement[][] = [];
    for (const column of columns) {
      const children = Array.from(column.children).filter(node => node.matches('col')) as HTMLElement[];
      if (children.length) for (const child of children) {
        const span = columnSpan(child); if (span === undefined) return undefined;
        for (let n = 0; n < span; n++) paints.push([child, column as HTMLElement]);
      } else {
        const span = columnSpan(column); if (span === undefined) return undefined;
        for (let n = 0; n < span; n++) paints.push([column as HTMLElement]);
      }
    }
    layers.push(...(paints[index] ?? []));
  }
  layers.push(table);
  for (let ancestor = table.parentElement; ancestor; ancestor = ancestor.parentElement) layers.push(ancestor);
  return layers;
}

/** Reads native colour with the caller's paint gate active. Never supplies a canvas/white fallback. */
export function readNativeSublistSurface(cell: HTMLElement, styles: Map<Element, CSSStyleDeclaration>): string | undefined {
  const owner = cell.ownerDocument.defaultView;
  if (!owner) return undefined;
  const read = (element: Element): CSSStyleDeclaration => {
    let result = styles.get(element);
    if (!result) { result = owner.getComputedStyle(element); styles.set(element, result); }
    return result;
  };
  try {
    // Effects on ancestors affect even an opaque cell.
    for (let ancestor: HTMLElement | null = cell; ancestor; ancestor = ancestor.parentElement) {
      const s = read(ancestor);
      if ((s.opacity && Number(s.opacity) !== 1) || (s.mixBlendMode && s.mixBlendMode !== 'normal')
        || (s.filter && s.filter !== 'none') || (s.backdropFilter && s.backdropFilter !== 'none')) return undefined;
    }
    const layers = cell.matches('td,th') ? tablePaintLayers(cell) : (() => {
      const items: HTMLElement[] = []; for (let item: HTMLElement | null = cell; item; item = item.parentElement) items.push(item); return items;
    })();
    if (!layers) return undefined;
    const colors: Rgba[] = [];
    for (const layer of layers) {
      const s = read(layer), color = readColor(s.backgroundColor);
      if (!color) return undefined;
      // A candidate's own image is preserved over a proven underlay. An ancestor
      // image cannot be cloned into a frozen cell without changing its meaning.
      if (layer !== cell && s.backgroundImage && s.backgroundImage !== 'none') return undefined;
      colors.push(color);
      if (color[3] === 1) {
        let result = [color[0], color[1], color[2]];
        for (let index = colors.length - 2; index >= 0; index--) {
          const next = colors[index]; result = result.map((channel, n) => next[n] * next[3] + channel * (1 - next[3]));
        }
        return 'rgb(' + result.map(Math.round).join(', ') + ')';
      }
    }
  } catch { /* Unavailable computed paint remains unknown. */ }
  return undefined;
}
/** An image underlay is useful paint, but cannot certify foreground readability. */
export function readNativeSublistSolidSurface(cell: HTMLElement, styles: Map<Element, CSSStyleDeclaration>): string | undefined {
  try {
    const owner = cell.ownerDocument.defaultView;
    if (!owner) return undefined;
    const paint = styles.get(cell) ?? owner.getComputedStyle(cell);
    if (paint.backgroundImage && paint.backgroundImage !== 'none') return undefined;
    // Generated boxes on any ancestor can cover even an opaque cell. Their
    // effective paint is not established by the ordinary table background walk.
    for (let node: HTMLElement | null = cell; node; node = node.parentElement) {
      for (const pseudo of ['::before', '::after']) {
        const style = owner.getComputedStyle(node, pseudo);
        if (style.content && style.content !== 'none' && style.content !== 'normal') return undefined;
      }
    }
    return readNativeSublistSurface(cell, styles);
  } catch { return undefined; }
}
interface SurfaceOptions {
  context: FeatureContext;
  document: Document;
  bridge: NativeStyleBridge;
  rowSelector: string;
  headerSelector: string;
  firstAttribute: string;
  freeze: boolean;
  firstVisible: (row: Element, cache: Map<HTMLElement, boolean>) => { cell: HTMLElement; value: 'cell' | 'header' } | undefined;
}
let surfaceSequence = 0;
export function installSublistSurfaces(options: SurfaceOptions): () => void {
  const { document: doc, bridge, context } = options;
  const root = doc.documentElement, body = doc.body, owner = doc.defaultView;
  const rows = new Set<Element>(), headers = new Set<HTMLElement>(), surfaces = new Set<HTMLElement>();
  const surfaceLeases = new Map<HTMLElement, { marker: NativeMarkerLease; paint: NativePropertyLease; foreground?: NativePropertyLease }>();
  const boundaries = new Map<HTMLElement, NativePropertyLease>();
  const eventCleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, listener: EventListener, capture = false) => {
    // Retain the removal before setup; a native setter may throw after mutation.
    eventCleanups.push(() => target.removeEventListener(type, listener, capture));
    target.addEventListener(type, listener, capture);
  };
  const firstMarkers = new Map<HTMLElement, { before: string | null; applied: string }>();
  const ceded = new WeakSet<HTMLElement>(), cededFirst = new WeakSet<HTMLElement>();
  const expectedStyles = new WeakMap<HTMLElement, string | null>();
  const expectedSurfaces = new WeakMap<HTMLElement, string>();
  const expectedBridgeMarkers = new WeakMap<HTMLElement, string | null>();
  const expectedFirstMarkers = new WeakMap<HTMLElement, string | null>();
  const dirtyRows = new Set<Element>(), dirtyPaint = new Set<HTMLElement>();
  const ownStyle = doc.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]');
  let disposed = false, queued = false, rediscover = false, flushing = false;
  let sampling: { before: string | null } | undefined;
  const restoreSampling = () => {
    const retained = sampling;
    if (!retained) return;
    const value = body.getAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE);
    if (value === retained.before || value !== '') { sampling = undefined; return; }
    try {
      if (retained.before === null) body.removeAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE);
      else body.setAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE, retained.before);
    } finally {
      // A setter may restore then throw. Keep cleanup only while our exact
      // temporary value still wins; a foreign value is permanently ceded.
      const actual = body.getAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE);
      if (actual === retained.before || actual !== '') sampling = undefined;
    }
  };
  const host = context.uiAdapter?.hostDocument;
  const hostRoot = host?.documentElement, hostBody = host?.body, hostUrl = host?.defaultView?.location.href;
  const contentUrl = owner?.location.href;
  const current = () => {
    try { return !disposed && !context.scope?.signal.aborted && !context.scope?.disposed && doc.documentElement === root && doc.body === body
      && owner?.location.href === contentUrl && (!context.uiAdapter || (context.uiAdapter.contentDocument === doc
        && context.uiAdapter.hostDocument === host && host?.documentElement === hostRoot && host.body === hostBody
        && host.defaultView?.location.href === hostUrl && context.url === hostUrl)); } catch { return false; }
  };
  const remember = (cell: HTMLElement) => {
    expectedStyles.set(cell, cell.getAttribute('style'));
    expectedBridgeMarkers.set(cell, cell.getAttribute(bridge.marker));
  };
  const release = (cell: HTMLElement) => {
    if (coordination.suspended()) { dirtyPaint.add(cell); return; }
    if (surfaces.has(cell) && (cell.getAttribute(bridge.marker) !== ''
      || cell.style.getPropertyValue(SUBLIST_SURFACE_VARIABLE) !== expectedSurfaces.get(cell)
      || cell.style.getPropertyPriority(SUBLIST_SURFACE_VARIABLE) !== '')) ceded.add(cell);
    const state = surfaceLeases.get(cell); surfaceLeases.delete(cell); surfaces.delete(cell);
    const failures: unknown[] = [];
    for (const lease of [state?.foreground, state?.paint, state?.marker]) try { lease?.release(); } catch (error) { failures.push(error); }
    try { remember(cell); } catch (error) { failures.push(error); }
    if (failures.length) throw new AggregateError(failures, 'Surface cleanup was incomplete.');
  };
  const removeFirst = (cell: HTMLElement) => {
    const state = firstMarkers.get(cell); if (!state) return;
    firstMarkers.delete(cell);
    if (cell.getAttribute(options.firstAttribute) === state.applied) {
      if (state.before === null) cell.removeAttribute(options.firstAttribute); else cell.setAttribute(options.firstAttribute, state.before);
      expectedFirstMarkers.set(cell, cell.getAttribute(options.firstAttribute));
    } else cededFirst.add(cell);
  };
  const discover = (node: Element) => {
    // A native receiver can redraw the complete cohort repeatedly. Retain one
    // fresh-discovery flag instead of accumulating each intermediate row tree.
    if (coordination.suspended()) { rediscover = true; return; }
    if (node.matches(options.rowSelector)) { rows.add(node); dirtyRows.add(node); }
    node.querySelectorAll(options.rowSelector).forEach(row => { rows.add(row); dirtyRows.add(row); });
    if (node.matches(options.headerSelector)) { headers.add(node as HTMLElement); dirtyPaint.add(node as HTMLElement); }
    node.querySelectorAll<HTMLElement>(options.headerSelector).forEach(cell => { headers.add(cell); dirtyPaint.add(cell); });
  };
  let popups: ReturnType<typeof installSublistPopupCoexistence> | undefined;
  let unsubscribe: (() => void) | undefined;
  const updateBoundaries = () => {
    const needed = new Set<HTMLElement>();
    for (const cell of [...headers, ...firstMarkers.keys()]) {
      if (!cell.isConnected || ceded.has(cell)) continue;
      const boundary = cell.closest<HTMLElement>('table,[role="grid"]'); if (boundary) needed.add(boundary);
    }
    for (const [node, lease] of boundaries) if (!needed.has(node)) { boundaries.delete(node); lease.release(); remember(node); }
    for (const node of needed) if (!boundaries.has(node)) {
      const lease = bridge.acquireInlineProperty(node, 'isolation', { owner: Symbol('sublist-boundary'), value: 'isolate' });
      if (lease) { boundaries.set(node, lease); remember(node); }
    }
  };
  const flushWrites = () => {
    const visibility = new Map<HTMLElement, boolean>();
    for (const row of dirtyRows) {
      if (!row.isConnected || !row.matches(options.rowSelector)) {
        for (const cell of firstMarkers.keys()) if (cell.parentElement === row) removeFirst(cell);
        rows.delete(row); continue;
      }
      if (!options.freeze) continue;
      const next = options.firstVisible(row, visibility);
      for (const cell of firstMarkers.keys()) if (cell.parentElement === row && cell !== next?.cell) removeFirst(cell);
      if (next && !cededFirst.has(next.cell)) {
        const state = firstMarkers.get(next.cell);
        if ((!state && next.cell.hasAttribute(options.firstAttribute)) || (state && next.cell.getAttribute(options.firstAttribute) !== state.applied)) {
          cededFirst.add(next.cell); firstMarkers.delete(next.cell);
        } else {
          const original = state?.before ?? next.cell.getAttribute(options.firstAttribute);
          firstMarkers.set(next.cell, { before: state ? state.before : original, applied: next.value }); dirtyPaint.add(next.cell);
          if (next.cell.getAttribute(options.firstAttribute) !== next.value) next.cell.setAttribute(options.firstAttribute, next.value);
          expectedFirstMarkers.set(next.cell, next.value);
        }
      }
    }
    dirtyRows.clear();
    for (const cell of firstMarkers.keys()) if (!cell.isConnected) removeFirst(cell);
    for (const cell of headers) if (!cell.isConnected || !cell.matches(options.headerSelector)) headers.delete(cell);
    for (const cell of surfaces) if (!cell.isConnected || (!headers.has(cell) && !firstMarkers.has(cell))) release(cell);
    updateBoundaries();
    if (!dirtyPaint.size) return;
    restoreSampling();
    sampling = { before: body.getAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE) };
    const native = new Map<HTMLElement, string | undefined>(), solid = new Map<HTMLElement, string | undefined>(), cache = new Map<Element, CSSStyleDeclaration>();
    try {
      body.setAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE, '');
      for (const cell of dirtyPaint) if (cell.isConnected && (headers.has(cell) || firstMarkers.has(cell)) && !ceded.has(cell)) {
        native.set(cell, readNativeSublistSurface(cell, cache)); solid.set(cell, readNativeSublistSolidSurface(cell, cache));
      }
    } finally {
      try { restoreSampling(); } finally { dirtyPaint.clear(); }
    }
    if (!current()) return;
    for (const [cell, color] of native) {
      if (!color) { release(cell); continue; }
      let state = surfaceLeases.get(cell);
      if (!state) {
        const marker = bridge.acquireMarker(cell);
        if (!marker) { ceded.add(cell); continue; }
        const paint = bridge.acquireInlineProperty(cell, SUBLIST_SURFACE_VARIABLE, { owner: Symbol('sublist-paint'), value: color });
        if (!paint) { marker.release(); remember(cell); ceded.add(cell); continue; }
        state = { marker, paint }; surfaceLeases.set(cell, state); surfaces.add(cell);
      }
      if (cell.getAttribute(bridge.marker) !== '' || state.marker.released || !state.paint.update(color)) {
        ceded.add(cell); release(cell); continue;
      }
      // Only actual active theme tokens and measured solid paint may own text.
      // Native controls/links retain their independent text colors and identities.
      const themeText = root.hasAttribute('data-nsp-color-theme') && root.classList.contains('nsp-color-theme-active')
        ? owner?.getComputedStyle(root).getPropertyValue('--nsp-theme-text').trim() : undefined;
      const measured = solid.get(cell);
      const correction = themeText && measured && !cell.querySelector('a,input,select,textarea,button,[contenteditable]')
        ? correctNativeSurfaceContrast(themeText, measured) : undefined;
      if (correction && nativeContrastRatio(themeText!, measured!)! < 4.5) {
        if (state.foreground) { if (!state.foreground.update(correction, 'important')) state.foreground.release(); }
        else state.foreground = bridge.acquireInlineProperty(cell, 'color', { owner: Symbol('sublist-measured-text'), value: correction, priority: 'important' });
        // Computed winner is checked, never interpreted as a whole-cell/control PASS.
        if (state.foreground && !(nativeContrastRatio(owner!.getComputedStyle(cell).color, measured!)! >= 4.5)) { state.foreground.release(); state.foreground = undefined; }
      } else { state.foreground?.release(); state.foreground = undefined; }
      remember(cell); expectedSurfaces.set(cell, cell.style.getPropertyValue(SUBLIST_SURFACE_VARIABLE)); surfaces.add(cell);
    }
  };
  const flush = () => {
    queued = false;
    if (!current() || coordination.suspended() || flushing || (!dirtyRows.size && !dirtyPaint.size)) return;
    flushing = true;
    try { flushWrites(); } finally { flushing = false; }
  };
  const schedule = () => { if (!current() || queued) return; queued = true; queueMicrotask(flush); };
  const allPaint = () => { headers.forEach(cell => dirtyPaint.add(cell)); firstMarkers.forEach((_state, cell) => dirtyPaint.add(cell)); };
  const allNative = () => { rows.forEach(row => dirtyRows.add(row)); allPaint(); };
  const onMutations = (records: MutationRecord[]) => {
    if (!current()) return;
    let relevant = false;
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement;
      if (!target || target === ownStyle || ownStyle?.contains(target)) continue;
      if (record.type === 'attributes' && ['data-nsp-native-popup-document', 'data-nsp-native-popup-evidence', SUBLIST_PAINT_SAMPLING_ATTRIBUTE].includes(record.attributeName ?? '')) continue;
      if (record.type === 'attributes' && record.attributeName === bridge.marker
        && expectedBridgeMarkers.has(target as HTMLElement)
        && target.getAttribute(bridge.marker) === expectedBridgeMarkers.get(target as HTMLElement)) continue;
      if (record.type === 'attributes' && record.attributeName === options.firstAttribute
        && expectedFirstMarkers.has(target as HTMLElement)
        && expectedFirstMarkers.get(target as HTMLElement) === target.getAttribute(options.firstAttribute)) continue;
      if (record.type === 'attributes' && record.attributeName === 'style' && expectedStyles.has(target as HTMLElement)
        && target.getAttribute('style') === expectedStyles.get(target as HTMLElement)) continue;
      // Keep foreign ownership/retirement live during a hold. Expected receiver
      // redraws merely retain dirty work; unrelated owned property cession must
      // invalidate the consumer before any immediate cleanup writes.
      if (coordination.suspended()) {
        const cell = target as HTMLElement;
        const state = surfaceLeases.get(cell);
        const first = firstMarkers.get(cell);
        if ((target === body && body.getAttribute(bridge.marker) !== '')
          || (state && (state.marker.released || state.paint.released || state.foreground?.released
            || cell.getAttribute(bridge.marker) !== '' || cell.style.getPropertyValue(SUBLIST_SURFACE_VARIABLE) !== expectedSurfaces.get(cell)
            || cell.style.getPropertyPriority(SUBLIST_SURFACE_VARIABLE) !== ''))
          || (first && cell.getAttribute(options.firstAttribute) !== first.applied)
          || (surfaces.has(cell) && (cell.hidden || cell.getAttribute('aria-hidden') === 'true'))) coordination.invalidate();
      }
      // Summary's own status/disabled rendering is not a native controller
      // transition. Native pointer/focus/input events remain observed, and every
      // popup admission still performs a fresh locate (never a cached empty).
      const summaryToolbar = target.closest('#nsp-summary-mass-setter-toolbar[data-nsp-injected="saved-search-summary-mass-setter"]');
      if (summaryToolbar && !summaryToolbar.matches('form,table,tr,td,th') && !target.matches('form,table,tr,td,th')) continue;
      popups?.invalidate();
      if (target.matches('head,style,link') || target.closest('style') || target === root || target === body) {
        // Owned style insert/removal alone must never invalidate native paint.
        if (record.type === 'childList' && [...record.addedNodes, ...record.removedNodes].every(node => node === ownStyle)) continue;
        if (record.type !== 'childList' || target.matches('head,style,link')) { allNative(); relevant = true; }
      }
      if (record.type === 'attributes' && (record.attributeName === 'class' || record.attributeName === 'role')
        && target !== root && target !== body && !target.closest('head')) discover(target);
      if (target.matches('col,colgroup')) {
        const table = target.closest('table');
        rows.forEach(row => { if (row.closest('table') === table) dirtyRows.add(row); });
        headers.forEach(cell => { if (cell.closest('table') === table) dirtyPaint.add(cell); });
        firstMarkers.forEach((_state, cell) => { if (cell.closest('table') === table) dirtyPaint.add(cell); });
        relevant = true;
      }
      if (record.type === 'childList') {
        for (const node of record.addedNodes) if (node.nodeType === 1 && node !== ownStyle) discover(node as Element);
        for (const node of record.removedNodes) if (node.nodeType === 1 && node !== ownStyle) {
          rows.forEach(row => { if ((node as Element).contains(row)) dirtyRows.add(row); });
          surfaces.forEach(cell => { if ((node as Element).contains(cell)) release(cell); });
        }
        relevant = true;
      }
      rows.forEach(row => { if (target.contains(row) || row.contains(target)) { dirtyRows.add(row); relevant = true; } });
      headers.forEach(cell => { if (target.contains(cell) || cell.contains(target)) { dirtyPaint.add(cell); relevant = true; } });
      firstMarkers.forEach((_state, cell) => { if (target.contains(cell) || cell.contains(target)) { dirtyPaint.add(cell); relevant = true; } });
    }
    if (relevant || dirtyRows.size || dirtyPaint.size) schedule();
  };
  const dispose = () => {
    if (disposed) { restoreSampling(); return; } disposed = true;
    coordination.dispose();
    const failures: unknown[] = [];
    const attempt = (action: () => void) => { try { action(); } catch (error) { failures.push(error); } };
    attempt(restoreSampling);
    attempt(() => unsubscribe?.()); attempt(() => popups?.destroy());
    for (const cleanup of eventCleanups.splice(0).reverse()) attempt(cleanup);
    for (const cell of [...firstMarkers.keys()]) attempt(() => removeFirst(cell));
    for (const cell of [...surfaces]) attempt(() => release(cell));
    for (const [node, lease] of boundaries) { attempt(() => lease.release()); attempt(() => remember(node)); } boundaries.clear();
    rows.clear(); headers.clear(); dirtyRows.clear(); dirtyPaint.clear();
    if (failures.length) throw new AggregateError(failures, 'Sublist teardown was incomplete.');
  };
  const coordination = registerOwnedAppearance(doc, {
    kind: 'surfaces',
    prepare: report => {
      if (flushing) { report?.('flushing'); return false; }
      if (sampling) { report?.('sampling'); return false; }
      if (body.getAttribute(bridge.marker) !== '') { report?.('marker-not-ready'); return false; }
      return true;
    },
    isCurrent: current,
    resume: () => { if (current()) { if (rediscover) { rediscover = false; discover(root); } allNative(); schedule(); } },
  });
  // The initializer owns its complete rollback before any discovery or setup.
  context.scope?.add(restoreSampling);
  context.scope?.add(dispose);
  if (!current()) return dispose;
  try {
    popups = installSublistPopupCoexistence({ context, document: doc, bridge, isCurrent: current, remember,
      ownsLayer: cell => !ceded.has(cell) && (headers.has(cell) || firstMarkers.has(cell)) });
    discover(root); flush();
    unsubscribe = subscribeDomMutations('fixed-sublist-surfaces:' + (++surfaceSequence), onMutations, root, {
    attributeFilter: ['style', 'class', 'role', 'hidden', 'aria-hidden', 'span', 'colspan', 'rowspan', bridge.marker, options.firstAttribute, 'data-theme', 'data-page-theme', 'data-nsp-color-theme', 'data-nsp-color-theme-palette', 'media', 'disabled', 'href', 'rel', 'src'],
    characterData: true,
  });
  const resize = () => { popups?.invalidate(); allNative(); schedule(); };
  const interactive = (event: Event) => { const target = event.target as Element | null; if (!target?.closest) return;
    popups?.invalidate();
    rows.forEach(row => { if (row.contains(target)) { dirtyRows.add(row); headers.forEach(cell => { if (row.contains(cell)) dirtyPaint.add(cell); }); firstMarkers.forEach((_state, cell) => { if (row.contains(cell)) dirtyPaint.add(cell); }); } }); schedule(); };
  const media = owner?.matchMedia?.('(prefers-color-scheme: dark)');
  if (owner) listen(owner, 'resize', resize); if (media) listen(media, 'change', resize);
  const events = ['pointerover', 'pointerout', 'pointerdown', 'pointerup', 'focusin', 'focusout', 'keydown', 'click', 'scroll'];
  events.forEach(type => listen(doc, type, interactive, true));
  const stylesheetLoad = (event: Event) => { if ((event.target as Element | null)?.matches?.('link[rel="stylesheet"]')) { allNative(); schedule(); } };
  listen(doc, 'load', stylesheetLoad, true);
  return dispose;
  } catch (error) {
    try { dispose(); } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Sublist initialization and rollback failed.');
    }
    throw error;
  }
}
