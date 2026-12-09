export interface ScriptFilterDecorationLease {
  update(): void;
  dispose(): void;
}

type Control = HTMLInputElement | HTMLTextAreaElement;
type Owner = 'date' | 'maxlength';
interface Anchors {
  form: HTMLFormElement;
  filterBlock: HTMLElement;
  table: HTMLTableElement;
  row: HTMLTableRowElement;
  wrapper: HTMLElement;
  bar: HTMLElement;
}
interface Field {
  control: Control;
  anchors: Anchors;
  slot: HTMLDivElement;
  contributions: Map<Owner, Contribution>;
}
interface Contribution {
  decoration: HTMLElement;
  field: Field;
  owner: Owner;
  live: boolean;
  lease: ScriptFilterDecorationLease;
}
interface Surface {
  anchors: Anchors;
  reserve: HTMLDivElement;
  fields: Map<Control, Field>;
  live: boolean;
  observer?: ResizeObserver;
  update(): void;
  remove(contribution: Contribution): void;
}

const surfaces = new WeakMap<HTMLTableElement, Surface>();
const decorations = new WeakMap<HTMLElement, Contribution>();
const RESERVE = 'data-nsp-script-filter-decorations';
const OWNED_CONTAINERS = `[${RESERVE}], [data-nsp-script-filter-decoration-slot]`;
const ANNOTATION = 'data-nsp-script-filter-annotation';
const NATIVE_STRUCTURE = 'input, textarea, select, button, label, form, table, thead, tbody, tfoot, tr, td, th, .uir-field-widget, .field_widget_pos, .uir-field-wrapper, .uir-field, .uir-field-input, .effectStatic';

function isVisible(element: HTMLElement): boolean {
  const win = element.ownerDocument.defaultView;
  if (!win) return false;
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    const style = win.getComputedStyle(current);
    if (current.hidden || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
  }
  return true;
}

function resolveAnchors(control: Control): Anchors | undefined {
  const doc = control.ownerDocument;
  if (!control.isConnected || !control.matches('input.input.uir-field--auto-size.uir-input-text') ||
    control.getAttribute('type')?.toLowerCase() !== 'text' ||
    !['ScriptNote_DATEfrom', 'ScriptNote_DATEto'].includes(control.id) ||
    doc.querySelectorAll(`[id="${control.id}"]`).length !== 1 ||
    !isVisible(control) || control.closest(`[${RESERVE}]`)) return;
  const forms = doc.querySelectorAll('#scriptnote_main_form');
  const form = control.closest<HTMLFormElement>('form');
  if (forms.length !== 1 || forms[0] !== form || !form?.matches('form.uir-machine-form')) return;
  const table = control.closest<HTMLTableElement>('table');
  const row = control.closest<HTMLTableRowElement>('tr');
  const wrapper = control.closest<HTMLElement>('.uir-field-wrapper');
  const inputSpan = control.parentElement;
  if (!table || !row || row.closest('table') !== table ||
    !wrapper?.matches('div.uir-field-wrapper') || wrapper.closest('table') !== table || !row.contains(wrapper) ||
    !inputSpan?.matches('span.effectStatic.uir-field-input') || inputSpan.id !== `scriptnote_${control.id}_fs` ||
    !inputSpan.parentElement?.matches('span.uir-field') || inputSpan.parentElement.parentElement !== wrapper ||
    !wrapper.parentElement?.matches('td') || wrapper.parentElement.parentElement !== row) return;
  const bars = [...form.children].filter((node) => node.matches('div.uir-list-control-bar'));
  if (bars.length !== 1) return;
  const bar = bars[0] as HTMLElement;
  const formChildren = [...form.children] as HTMLElement[];
  const beforeBar = formChildren.slice(0, formChildren.indexOf(bar));
  const directTables = beforeBar.filter((node) => node.matches('table'));
  const filterBlocks = beforeBar.filter((node) => node.matches('div.uir-list-filters'));
  let filterBlock: HTMLElement | undefined;
  if (directTables.length === 1 && directTables[0] === table && filterBlocks.length === 0) {
    filterBlock = table;
  } else if (directTables.length === 0 && filterBlocks.length === 1 &&
    filterBlocks[0].querySelectorAll('table').length === 1 && table.parentElement === filterBlocks[0]) {
    filterBlock = filterBlocks[0];
  }
  if (!filterBlock || bar.contains(control)) return;
  const next = filterBlock.nextElementSibling;
  const ownedReserve = surfaces.get(table)?.reserve;
  if (next !== bar && !(next === ownedReserve && next?.nextElementSibling === bar)) return;
  return { form, filterBlock, table, row, wrapper, bar };
}

function sameAnchors(a: Anchors, b: Anchors | undefined): boolean {
  return !!b && a.form === b.form && a.filterBlock === b.filterBlock && a.table === b.table && a.row === b.row &&
    a.wrapper === b.wrapper && a.bar === b.bar;
}

function eligibleDecoration(control: Control, owner: Owner, decoration: HTMLElement): boolean {
  const managed = decorations.get(decoration);
  return decoration.ownerDocument === control.ownerDocument && decoration !== control &&
    decoration.getAttribute(ANNOTATION) === owner &&
    (managed ? managed.live && decoration.parentElement === managed.field.slot : !decoration.parentNode) &&
    !decoration.matches(OWNED_CONTAINERS) && !decoration.querySelector(OWNED_CONTAINERS) &&
    !decoration.contains(control) && !decoration.matches(NATIVE_STRUCTURE) &&
    !decoration.querySelector(NATIVE_STRUCTURE);
}

/** Avoid triggering resize/mutation consumers when nothing changed. */
function setStyle(element: HTMLElement, property: string, value: string): void {
  if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value);
}

function setPixels(element: HTMLElement, property: string, value: number): void {
  // Match CSS serialization precision so fractional arithmetic cannot cause
  // repeated attribute mutations for an otherwise unchanged measurement.
  setStyle(element, property, `${Math.round(value * 1e6) / 1e6}px`);
}

interface ClientViewport {
  left: number;
  right: number;
}

/**
 * Retains native horizontal scrolling when its anchor is offscreen, but prevents
 * an owned slot from crossing a clipping client's right edge while that anchor
 * remains visible. All arguments are rendered coordinates.
 */
export function calculateVisibleSlotWidth(
  slotLeft: number,
  slotWidth: number,
  controlLeft: number,
  controlRight: number,
  clippingClients: readonly ClientViewport[],
): number | undefined {
  if (![slotLeft, slotWidth, controlLeft, controlRight].every(Number.isFinite) || slotWidth < 0) return;
  let visibleRight = Infinity;
  for (const client of clippingClients) {
    if (!Number.isFinite(client.left) || !Number.isFinite(client.right) || client.right < client.left) return;
    // Do not re-position/re-size a decoration whose native control has entered
    // the ancestor's horizontal overflow region; it must follow native scroll.
    if (controlLeft < client.left || controlRight > client.right) return;
    visibleRight = Math.min(visibleRight, client.right);
  }
  if (!Number.isFinite(visibleRight)) return;
  const clamped = Math.max(0, Math.min(slotWidth, visibleRight - slotLeft));
  return clamped < slotWidth ? clamped : undefined;
}

function clippingClientViewport(element: HTMLElement, ownerWindow: Window): ClientViewport | undefined {
  const overflowX = ownerWindow.getComputedStyle(element).overflowX;
  const horizontallyClipping = overflowX === 'hidden' || overflowX === 'clip' || overflowX === 'scroll' ||
    (overflowX === 'auto' && element.scrollWidth > element.clientWidth);
  if (!horizontallyClipping || element.clientWidth <= 0) return;
  const rect = element.getBoundingClientRect();
  const scale = element.offsetWidth > 0 ? rect.width / element.offsetWidth : rect.width / element.clientWidth;
  if (!Number.isFinite(scale) || scale <= 0) return;
  return {
    left: rect.left + element.clientLeft * scale,
    right: rect.left + (element.clientLeft + element.clientWidth) * scale,
  };
}

function clippingClientViewports(control: HTMLElement, ownerWindow: Window): ClientViewport[] {
  const clients: ClientViewport[] = [];
  for (let ancestor = control.parentElement; ancestor; ancestor = ancestor.parentElement) {
    const viewport = clippingClientViewport(ancestor, ownerWindow);
    if (viewport) clients.push(viewport);
  }
  return clients;
}

function clippingClientElements(control: HTMLElement, ownerWindow: Window): HTMLElement[] {
  const elements: HTMLElement[] = [];
  for (let ancestor = control.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (clippingClientViewport(ancestor, ownerWindow)) elements.push(ancestor);
  }
  return elements;
}

function createSurface(anchors: Anchors): Surface {
  const { form, filterBlock, table } = anchors;
  const reserve = form.ownerDocument.createElement('div');
  reserve.setAttribute(RESERVE, '1');
  reserve.className = 'nsp-script-filter-decorations';
  reserve.style.cssText = 'position:relative;display:block;box-sizing:border-box;width:100%;height:0px;padding:0px;border:0px;';
  filterBlock.insertAdjacentElement('afterend', reserve);
  const win = form.ownerDocument.defaultView;
  const scrollTargets = new Set<HTMLElement>();
  const onScroll = () => surface.update();
  const syncScrollTargets = () => {
    const next = new Set<HTMLElement>();
    for (const field of surface.fields.values()) {
      if (field.contributions.size > 0) {
        for (const element of clippingClientElements(field.control, win ?? window)) next.add(element);
      }
    }
    for (const element of scrollTargets) {
      if (!next.has(element)) {
        element.removeEventListener('scroll', onScroll, true);
        scrollTargets.delete(element);
      }
    }
    for (const element of next) {
      if (!scrollTargets.has(element)) {
        element.addEventListener('scroll', onScroll, { capture: true, passive: true });
        scrollTargets.add(element);
      }
    }
  };

  const surface: Surface = {
    anchors, reserve, fields: new Map(), live: true,
    remove(contribution) {
      if (!contribution.live) return;
      contribution.live = false;
      const { field, owner, decoration } = contribution;
      if (field.contributions.get(owner) !== contribution) return;
      field.contributions.delete(owner);
      decorations.delete(decoration);
      decoration.remove();
      if (field.contributions.size === 0) {
        surface.observer?.unobserve(field.control);
        surface.observer?.unobserve(field.anchors.wrapper);
        surface.observer?.unobserve(field.slot);
        field.slot.remove();
        surface.fields.delete(field.control);
      }
      if (surface.fields.size === 0) {
        surface.live = false;
        surface.observer?.disconnect();
        win?.removeEventListener('resize', surface.update);
        for (const element of scrollTargets) element.removeEventListener('scroll', onScroll, true);
        scrollTargets.clear();
        reserve.remove();
        if (surfaces.get(table) === surface) surfaces.delete(table);
      }
    },
    update() {
      if (!surface.live) return;
      const currentSurface = reserve.isConnected && reserve.parentElement === form &&
        filterBlock.nextElementSibling === reserve && reserve.nextElementSibling === anchors.bar;
      for (const field of [...surface.fields.values()]) {
        const currentField = currentSurface && field.slot.parentElement === reserve &&
          sameAnchors(field.anchors, resolveAnchors(field.control));
        for (const contribution of [...field.contributions.values()]) {
          if (!currentField || contribution.decoration.parentElement !== field.slot) surface.remove(contribution);
        }
      }
      if (!surface.live) return;
      syncScrollTargets();
      const rootRect = reserve.getBoundingClientRect();
      // DOMRects use rendered coordinates; CSS lengths below use the reserve's
      // layout units. Computed width preserves fractions that clientWidth rounds.
      // The owned reserve has no padding/border, so both describe the same box.
      const computedWidth = win?.getComputedStyle(reserve).width ?? '';
      const layoutWidth = computedWidth.endsWith('px') ? Number.parseFloat(computedWidth) : reserve.clientWidth;
      const measurable = Number.isFinite(layoutWidth) && layoutWidth > 0 &&
        Number.isFinite(rootRect.width) && rootRect.width > 0;
      const layoutPerRendered = measurable ? layoutWidth / rootRect.width : 0;
      let height = 0;
      for (const field of surface.fields.values()) {
        const controlRect = field.control.getBoundingClientRect();
        const wrapperRect = field.anchors.wrapper.getBoundingClientRect();
        const left = measurable ? Math.max(0, Math.min(layoutWidth, (controlRect.left - rootRect.left) * layoutPerRendered)) : 0;
        const nativeWidth = Math.max(controlRect.width, wrapperRect.right - controlRect.left) * layoutPerRendered;
        const baseWidth = measurable ? Math.max(0, Math.min(nativeWidth, layoutWidth - left)) : 0;
        const slotLeft = measurable ? rootRect.left + left / layoutPerRendered : controlRect.left;
        const clientWidth = measurable ? calculateVisibleSlotWidth(
          slotLeft,
          nativeWidth / layoutPerRendered,
          controlRect.left,
          controlRect.right,
          clippingClientViewports(field.control, win ?? window),
        ) : undefined;
        const width = clientWidth === undefined
          ? baseWidth
          : Math.max(0, Math.min(baseWidth, clientWidth * layoutPerRendered));
        setPixels(field.slot, 'left', left);
        setPixels(field.slot, 'width', width);
        // CSS zoom scales both axes equally; convert height before reserving
        // space in normal flow so the native bar cannot overlap annotations.
        if (measurable) height = Math.max(height, field.slot.getBoundingClientRect().height * layoutPerRendered);
      }
      setPixels(reserve, 'height', Math.ceil(height));
    },
  };
  const Observer = win?.ResizeObserver;
  if (Observer) {
    surface.observer = new Observer(() => surface.update());
    surface.observer.observe(table);
    surface.observer.observe(reserve);
  }
  win?.addEventListener('resize', surface.update);
  surfaces.set(table, surface);
  return surface;
}

/**
 * Places caller-owned annotations below the native Script execution filters.
 * Never moves or styles native controls, wrappers, cells, rows or calendars.
 * Call update() after annotation text changes; stale/detached leases only retire.
 * Initial annotations must be detached and explicitly transfer ownership with
 * data-nsp-script-filter-annotation="date" or "maxlength", matching owner.
 * Generic extension markers never authorize adopting native/connected nodes.
 * Unsupported or ambiguous markup returns undefined for the caller's fallback.
 */
export function acquireScriptFilterDecoration(
  control: Control,
  owner: Owner,
  decoration: HTMLElement,
): ScriptFilterDecorationLease | undefined {
  const anchors = resolveAnchors(control);
  if (!anchors || (owner !== 'date' && owner !== 'maxlength') || !eligibleDecoration(control, owner, decoration)) return;
  const owned = decorations.get(decoration);
  if (owned && (owned.field.control !== control || owned.owner !== owner)) return;
  let surface = surfaces.get(anchors.table);
  surface?.update();
  // update() may retire an invalid surface; never reanimate the caller's old node.
  if (owned) return owned.live ? owned.lease : undefined;
  surface = surfaces.get(anchors.table) ?? createSurface(anchors);
  let field = surface.fields.get(control);
  if (!field) {
    const slot = control.ownerDocument.createElement('div');
    slot.setAttribute('data-nsp-script-filter-decoration-slot', '1');
    slot.className = 'nsp-script-filter-decoration-slot';
    slot.style.cssText = 'position:absolute;top:0px;display:flex;flex-direction:column;align-items:stretch;box-sizing:border-box;min-width:0;overflow-wrap:anywhere;';
    surface.reserve.append(slot);
    field = { control, anchors, slot, contributions: new Map() };
    surface.fields.set(control, field);
    surface.observer?.observe(control);
    surface.observer?.observe(anchors.wrapper);
    surface.observer?.observe(slot);
  }
  const previous = field.contributions.get(owner);
  const targetSurface = surface;
  const contribution: Contribution = {
    decoration, field, owner, live: true,
    lease: {
      update() { if (contribution.live) targetSurface.update(); },
      dispose() {
        targetSurface.remove(contribution);
        targetSurface.update();
      },
    },
  };
  // Install the successor before retiring its predecessor so peer/slot resources survive.
  field.contributions.set(owner, contribution);
  decorations.set(decoration, contribution);
  if (previous) {
    previous.live = false;
    decorations.delete(previous.decoration);
    previous.decoration.remove();
  }
  const date = field.contributions.get('date')?.decoration;
  const maxlength = field.contributions.get('maxlength')?.decoration;
  for (const node of [date, maxlength]) {
    if (node) field.slot.append(node);
  }
  surface.update();
  return contribution.lease;
}
