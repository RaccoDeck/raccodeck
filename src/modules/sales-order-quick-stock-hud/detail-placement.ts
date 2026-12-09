import { isComputedVisible } from '../../core/dom/visible';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { OWNED } from './row-reader';
import { inventoryPanelWidth } from '../../core/inventory/display';

const MAX_TOOLTIPS = 8;
const MAX_DISCOVERY_CANDIDATES = 64;
const MAX_OPACITY_ANCESTORS = 32;
const EDGE = 8;
const GAP = 4;
const MIN_SCROLL_HEIGHT = 240;
// NetSuite first inserts an unanchored, offscreen preview, then anchors it in a
// later task. Observe both native states so the existing visibility/rect checks
// can keep preparation invisible and react when the same node becomes visible.
const RECORD_PREVIEW = 'div[role="tooltip"][data-role="tooltip"][data-state="floating"]:is([data-anchor="false"],[data-anchor="true"])[data-style="popover"][data-widget="Popover"]';
let sequence = 0;

function hasVisibleOpacity(element: HTMLElement): boolean {
  let ancestor: HTMLElement | null = element;
  for (let depth = 0; ancestor && depth < MAX_OPACITY_ANCESTORS; depth++, ancestor = ancestor.parentElement) {
    if (Number.parseFloat(ancestor.ownerDocument.defaultView?.getComputedStyle(ancestor).opacity ?? '') === 0) return false;
  }
  // Do not move the detail on the basis of an unverified deeper visibility chain.
  return ancestor === null;
}

/** Move only our detail around native labels and record previews. No native writes. */
export function bindStockDetailPlacement(hud: HTMLElement, surface: HTMLElement, host: HTMLElement, current: () => boolean): () => void {
  const doc = hud.ownerDocument;
  const body = doc.body;
  const originalMaxHeight = surface.style.maxHeight;
  const candidates = () => doc.querySelectorAll<HTMLElement>(`div.uir-machine-tooltip, body > ${RECORD_PREVIEW}`);
  const tooltips: HTMLElement[] = [];
  const isNative = (node: Node): node is HTMLElement => node.nodeType === 1 && (node as Element).tagName === 'DIV'
    && !(node as Element).closest(OWNED) && ((node as Element).classList.contains('uir-machine-tooltip')
      || (node.parentElement === body && (node as Element).matches(RECORD_PREVIEW)));
  // Preserve admitted existing nested containers; late discovery is direct-body only.
  const native = candidates();
  for (let index = 0; index < Math.min(native.length, MAX_TOOLTIPS); index++) {
    const element = native[index] as HTMLElement;
    if (isNative(element)) tooltips.push(element);
  }
  const initialNested = new Set(tooltips.filter(element => element.parentElement !== body));
  const watches = new Map<HTMLElement, () => void>();
  const id = ++sequence;
  let watchSequence = 0;
  let reconcilePending = true;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const place = () => {
    timer = undefined;
    if (disposed || !current() || doc.body !== body) return;
    if (reconcilePending) { reconcile(); reconcilePending = false; }
    const viewportWidth = doc.defaultView?.innerWidth ?? 360;
    const viewportHeight = doc.defaultView?.innerHeight ?? 600;
    const width = inventoryPanelWidth(surface, viewportWidth);
    const previousScrollTop = surface.scrollTop;
    surface.style.width = `${width}px`;
    surface.style.maxHeight = originalMaxHeight;
    const height = surface.getBoundingClientRect().height;
    const anchor = hud.getBoundingClientRect();
    const clampX = (x: number) => Math.max(EDGE, Math.min(x, viewportWidth - width - EDGE));
    const clampY = (y: number) => Math.max(EDGE, Math.min(y, viewportHeight - height - EDGE));
    const below = anchor.bottom + GAP;
    const normal = { left: clampX(anchor.left), top: clampY(below + height > viewportHeight - EDGE ? anchor.top - height - GAP : below) };
    const obstacles = tooltips.filter(element => element.isConnected && hasVisibleOpacity(element) && isComputedVisible(element, OWNED))
      .map(element => element.getBoundingClientRect())
      .filter(rect => [rect.left, rect.top, rect.right, rect.bottom, rect.width, rect.height].every(Number.isFinite)
        && rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0 && rect.left < viewportWidth && rect.top < viewportHeight);
    const free = (left: number, top: number, candidateHeight = height) => obstacles.every(rect => left + width <= rect.left || left >= rect.right
      || top + candidateHeight <= rect.top || top >= rect.bottom);
    let chosen = normal;
    if (!free(normal.left, normal.top)) {
      const xs = new Set([normal.left, EDGE, clampX(viewportWidth)]);
      for (const rect of obstacles) {
        xs.add(clampX(rect.left - width - GAP)); xs.add(clampX(rect.right + GAP));
        xs.add(clampX(rect.left - width)); xs.add(clampX(rect.right));
      }
      const findFree = (gap: number) => {
        const fullXs = new Set([normal.left, EDGE, clampX(viewportWidth)]);
        const ys = new Set([normal.top, EDGE, clampY(viewportHeight)]);
        for (const rect of obstacles) {
          fullXs.add(clampX(rect.left - width - gap)); fullXs.add(clampX(rect.right + gap));
          ys.add(clampY(rect.top - height - gap)); ys.add(clampY(rect.bottom + gap));
        }
        // At most 361 candidates per pass; the exact-edge fallback doubles this bound.
        let distance = Infinity;
        let found: typeof normal | undefined;
        for (const left of fullXs) for (const top of ys) {
          const nextDistance = (left - normal.left) ** 2 + (top - normal.top) ** 2;
          if (nextDistance < distance && free(left, top)) { found = { left, top }; distance = nextDistance; }
        }
        return found;
      };
      const full = findFree(GAP) ?? findFree(0);
      if (full) chosen = full;
      else {
        // Up to 35 horizontal candidates and nine bands each. Keep a usable
        // scroll area and prefer the tallest fit before proximity to the anchor.
        let reduced: { left: number; top: number; height: number; distance: number } | undefined;
        for (const gap of [GAP, 0]) {
          for (const left of xs) {
            const blockers = obstacles.filter(rect => left < rect.right && left + width > rect.left).sort((a, b) => a.top - b.top);
            let start = EDGE;
            for (const blocker of [...blockers, null]) {
              const end = Math.min(viewportHeight - EDGE, blocker ? blocker.top - gap : viewportHeight - EDGE);
              const candidateHeight = Math.min(height, end - start);
              if (candidateHeight >= Math.min(MIN_SCROLL_HEIGHT, height)) {
                const top = Math.max(start, Math.min(normal.top, end - candidateHeight));
                const distance = (left - normal.left) ** 2 + (top - normal.top) ** 2;
                if (!reduced || candidateHeight > reduced.height || (candidateHeight === reduced.height && distance < reduced.distance)) {
                  reduced = { left, top, height: candidateHeight, distance };
                }
              }
              if (blocker) start = Math.max(start, blocker.bottom + gap);
            }
          }
          if (reduced) break;
        }
        if (reduced) {
          surface.style.maxHeight = `${reduced.height}px`;
          const measuredHeight = surface.getBoundingClientRect().height;
          if (Number.isFinite(measuredHeight) && measuredHeight >= Math.min(MIN_SCROLL_HEIGHT, height)
            && measuredHeight <= reduced.height && free(reduced.left, reduced.top, measuredHeight)) chosen = reduced;
          else surface.style.maxHeight = originalMaxHeight;
        }
        // A fully obstructed viewport retains normal placement; never hide native UI.
      }
    }
    host.style.left = `${chosen.left}px`; host.style.top = `${chosen.top}px`;
    surface.scrollTop = previousScrollTop;
  };
  const schedule = () => {
    reconcilePending = true;
    if (!disposed && timer === undefined) timer = setTimeout(place, 16);
  };
  function reconcile() {
    const next: HTMLElement[] = [];
    const native = candidates();
    for (let index = 0; index < Math.min(native.length, MAX_DISCOVERY_CANDIDATES) && next.length < MAX_TOOLTIPS; index++) {
      const element = native[index] as HTMLElement;
      if (isNative(element) && (element.parentElement === body || initialNested.has(element))) next.push(element);
    }
    for (const [element, remove] of watches) if (!next.includes(element)) { remove(); watches.delete(element); }
    for (const element of next) if (!watches.has(element)) watches.set(element,
      subscribeDomMutations(`stock-hud-tooltip:${id}:${++watchSequence}`, schedule, element,
        { attributeFilter: ['style', 'class', 'hidden', 'aria-hidden', 'role', 'data-role', 'data-state', 'data-anchor', 'data-style', 'data-widget',
          'data-nsp-injected', 'data-nsp-shadow-surface', 'data-nsp-placement-slot'], characterData: true }));
    tooltips.splice(0, tooltips.length, ...next);
  }
  // The observed native popup is appended directly to body. Discover only this
  // shallow child list through the shared bus, without native attribute traffic.
  const removeDiscovery = body ? subscribeDomMutations(`stock-hud-tooltip-discovery:${id}`, records => {
    if (disposed || !current()) return;
    if (records.some(record => record.target === body && [...record.addedNodes, ...record.removedNodes]
      .some(node => watches.has(node as HTMLElement) || isNative(node)))) schedule();
  }, body, { subtree: false }) : () => {};
  place();
  return () => {
    disposed = true;
    removeDiscovery();
    if (timer !== undefined) clearTimeout(timer);
    for (const remove of watches.values()) remove();
    watches.clear();
    surface.style.maxHeight = originalMaxHeight;
  };
}
