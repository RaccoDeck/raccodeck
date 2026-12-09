import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from './overlay-layer-manager';

export interface ShadowPanel {
  body: HTMLElement;
  destroy: () => void;
  host: HTMLElement;
  setBody: (content: Node) => void;
}

export interface ShadowPanelOptions {
  id: string;
  title: string;
}

interface ActiveShadowPanel {
  destroy(): void;
  lease: OverlayLease;
}

const activePanels = new WeakMap<Document, Map<string, ActiveShadowPanel>>();

function panelsFor(document: Document): Map<string, ActiveShadowPanel> {
  let panels = activePanels.get(document);
  if (!panels) {
    panels = new Map();
    activePanels.set(document, panels);
  }
  return panels;
}

export function createShadowPanel(options: ShadowPanelOptions): ShadowPanel {
  const panels = panelsFor(document);
  panels.get(options.id)?.destroy();
  const existing = document.getElementById(options.id);
  existing?.remove();

  const lease = claimOverlay({
    document,
    owner: 'shadow-panel',
    slot: options.id,
    layer: OVERLAY_LAYER.panel,
    lane: OVERLAY_LANE.bottomEnd,
  });
  const host = lease.host;
  host.id = options.id;

  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; display: block; box-sizing: border-box; }
    .panel {
      width: min(420px, calc(100vw - 32px));
      max-height: min(620px, calc(100vh - 32px));
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      box-shadow: 0 16px 40px rgba(15, 23, 42, 0.24);
      color: #0f172a;
      font: 13px/1.4 Segoe UI, Arial, sans-serif;
      overflow: hidden;
    }
    .header {
      align-items: center;
      background: #0f172a;
      color: #ffffff;
      display: flex;
      justify-content: space-between;
      padding: 8px 10px;
    }
    .title { font-weight: 600; }
    .close {
      background: transparent;
      border: 0;
      color: #ffffff;
      cursor: pointer;
      font: inherit;
      padding: 2px 6px;
    }
    .body {
      max-height: 560px;
      overflow: auto;
      padding: 10px;
    }
    button, input, textarea, select {
      font: inherit;
    }
    button {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      background: #f8fafc;
      cursor: pointer;
      padding: 4px 8px;
    }
    input, textarea {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      box-sizing: border-box;
      padding: 6px 8px;
      width: 100%;
    }
    table { border-collapse: collapse; width: 100%; }
    td, th { border-bottom: 1px solid #e2e8f0; padding: 4px 2px; text-align: left; vertical-align: top; }
    code { background: #f1f5f9; border-radius: 4px; padding: 1px 3px; }
    .muted { color: #64748b; }
    .row-actions { display: flex; gap: 6px; justify-content: flex-end; }
  `;

  const panel = document.createElement('section');
  panel.className = 'panel';
  const header = document.createElement('header');
  header.className = 'header';
  const title = document.createElement('span');
  title.className = 'title';
  title.textContent = options.title;
  const close = document.createElement('button');
  close.className = 'close';
  close.type = 'button';
  close.textContent = 'x';
  const body = document.createElement('div');
  body.className = 'body';

  let destroyed = false;
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    if (!path.includes(host) && !(event.target instanceof Node && host.contains(event.target))) return;
    event.preventDefault();
    event.stopPropagation();
    destroy();
  };
  document.addEventListener('keydown', onKeydown, true);

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    document.removeEventListener('keydown', onKeydown, true);
    lease.release();
    if (panels.get(options.id)?.lease === lease) panels.delete(options.id);
  };

  close.addEventListener('click', destroy);
  header.append(title, close);
  panel.append(header, body);
  root.append(style, panel);

  panels.set(options.id, { destroy, lease });

  return {
    body,
    destroy,
    host,
    setBody(content) {
      body.textContent = '';
      body.appendChild(content);
    },
  };
}
