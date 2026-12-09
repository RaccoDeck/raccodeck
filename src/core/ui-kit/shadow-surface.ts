import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLane,
  type OverlayLayer,
  type OverlayLease,
} from './overlay-layer-manager';
import { bindShadowTheme } from './shadow-theme';

export interface ShadowSurfaceOptions {
  document: Document;
  owner: string;
  slot: string;
  css: string;
  /** Closed surfaces expose their root only to their owning controller. */
  mode?: ShadowRootMode;
  layer?: OverlayLayer;
  depth?: number;
  lane?: OverlayLane;
  variables?: Readonly<Record<`--${string}`, string>>;
  onRequestClose?: () => void;
}

export interface ShadowSurface {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  readonly lease: OverlayLease;
  destroy: () => void;
}

const surfaceRoots = new WeakMap<HTMLElement, ShadowRoot>();

/** Creates a document-scoped, overlay-managed, independently styled surface. */
export function createShadowSurface(options: ShadowSurfaceOptions): ShadowSurface {
  let destroyed = false;
  const lease = claimOverlay({
    document: options.document,
    owner: options.owner,
    slot: options.slot,
    layer: options.layer ?? OVERLAY_LAYER.panel,
    depth: options.depth,
    lane: options.lane ?? OVERLAY_LANE.free,
    onRequestClose: options.onRequestClose,
  });
  const host = lease.host;
  host.setAttribute('data-nsp-shadow-surface', options.owner);
  // A reconciled owner/slot can retain its portal host until a previous
  // lifecycle lease releases. Reuse that root rather than attempting a second
  // attachment; the newest surface owns its contents from this point.
  const existingRoot = surfaceRoots.get(host) ?? host.shadowRoot;
  if (existingRoot && existingRoot.mode !== (options.mode ?? 'open')) {
    lease.release();
    throw new Error('A shadow surface cannot change mode while its slot is leased.');
  }
  const removeTheme = bindShadowTheme(host);
  for (const [name, value] of Object.entries(options.variables ?? {})) host.style.setProperty(name, value);
  const root = existingRoot ?? host.attachShadow({ mode: options.mode ?? 'open' });
  surfaceRoots.set(host, root);
  root.replaceChildren();
  const style = options.document.createElement('style');
  style.textContent = `:host([hidden]) { display: none; }\n:host { all: initial; display: block; box-sizing: border-box; }\n${options.css}`;
  root.append(style);
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !options.onRequestClose) return;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (!path.includes(host) && !(event.target instanceof Node && host.contains(event.target))) return;
    event.preventDefault();
    event.stopPropagation();
    options.onRequestClose();
  };
  options.document.addEventListener('keydown', onKeydown, true);
  return {
    host,
    root,
    lease,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      options.document.removeEventListener('keydown', onKeydown, true);
      removeTheme();
      lease.release();
    },
  };
}
