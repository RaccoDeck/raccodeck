import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { resolveNetSuitePageContext } from '../../platform/netsuite/page-context';
import { createNetSuitePlacementLease, type NetSuitePlacementLease } from '../../platform/netsuite/placement-lease';
import { createShadowSurface } from '../../core/ui-kit/shadow-surface';
import { OVERLAY_LAYER } from '../../core/ui-kit/overlay-layer-manager';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { t } from '../../ui/i18n';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import {
  ActiveScriptsDrawer,
  ACTIVE_SCRIPTS_HUD_SHADOW_CSS,
} from './components/ActiveScriptsDrawer';
import {
  introspectActiveScripts,
  type ActiveScriptsData,
} from './services/script-introspection';

export const OWNER = 'active-scripts-hud';

// Active session state
let activeLease: NetSuitePlacementLease | undefined;
let activeDrawer: { dispose(): void; scope?: FeatureContext['scope'] } | undefined;

function mountHud(mount: HTMLElement, context: FeatureContext, targetDoc: Document, win: Window, onClose: () => void) {
  const root = createRoot(mount);
  let disposed = false;
  let sequence = 0;
  let copySequence = 0;
  let data: ActiveScriptsData = { clientScripts: [], userEventScripts: [], workflows: [] };
  let loading = true;
  let copyStatus = '';
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    sequence++; copySequence++;
    root.unmount();
    session.dispose();
  };
  const session = createInspectionPanelSession(mount, context, OWNER, () => { dispose(); onClose(); });
  session.scope.add(dispose);
  const current = () => {
    if (disposed) return false;
    if (session.target.contentDocument !== targetDoc) { dispose(); onClose(); return false; }
    return session.isCurrent();
  };
  const render = () => {
    if (!current()) return;
    flushSync(() => root.render(React.createElement(ActiveScriptsDrawer, {
      data, loading, copyStatus, onClose,
      onRefresh: () => { void load(); },
      onCopy: async (text: string) => {
        if (!current()) return false;
        const capturedData = data;
        const request = ++copySequence;
        try {
          await copyTextToClipboard(text, mount.ownerDocument, { allowFallback: false, signal: session.signal, timeoutMs: 5000 });
          if (!current() || data !== capturedData || request !== copySequence) return false;
          copyStatus = t('activeScriptsHudCopied', 'Copied to clipboard.');
          render(); return true;
        } catch {
          if (!current() || data !== capturedData || request !== copySequence) return false;
          copyStatus = t('activeScriptsHudCopyFailed', 'Clipboard copy failed.');
        }
        render();
        return false;
      },
    })));
  };
  const load = async () => {
    if (!current()) return;
    const request = ++sequence;
    loading = true; copyStatus = ''; render();
    try {
      const result = await introspectActiveScripts(targetDoc, win);
      if (current() && request === sequence) data = result;
    } catch (error) {
      if (current() && request === sequence) data = { ...data, error: error instanceof Error ? error.message : String(error) };
    } finally {
      if (current() && request === sequence) { loading = false; render(); }
    }
  };
  render();
  return { dispose, load };
}

export function closeActiveDrawer(): void {
  activeDrawer?.dispose();
}

export function openScriptsHudDrawer(
  hostDoc: Document = document,
  targetDoc: Document = hostDoc,
  win: Window = window,
  context: FeatureContext = { url: hostDoc.location?.href || targetDoc.location?.href || win.location.href, uiAdapter: resolveNetSuiteUiAdapter(hostDoc) },
): void {
  if (activeDrawer) {
    closeActiveDrawer();
    return;
  }

  const dispose = () => owner.dispose();
  let activeSurface: ReturnType<typeof createShadowSurface>;
  activeSurface = createShadowSurface({
    document: hostDoc,
    owner: OWNER,
    slot: 'drawer',
    layer: OVERLAY_LAYER.panel,
    css: ACTIVE_SCRIPTS_HUD_SHADOW_CSS,
    onRequestClose: dispose,
  });

  const host = activeSurface.host;
  host.style.position = 'fixed';
  host.style.top = '0';
  host.style.right = '0';
  host.style.bottom = '0';
  host.style.zIndex = '10'; // Bounded by OVERLAY_LAYER.panel (<= 99)

  const mount = hostDoc.createElement('div'); activeSurface.root.append(mount);
  let hud: ReturnType<typeof mountHud> | undefined;
  let disposed = false;
  const owner = { scope: context.scope, dispose() {
    if (disposed) return;
    disposed = true; hud?.dispose(); activeSurface.destroy();
    if (activeDrawer === owner) activeDrawer = undefined;
  } };
  activeDrawer = owner;
  hud = mountHud(mount, context, targetDoc, win, dispose);
  if (disposed) hud.dispose(); else void hud.load();
}

function mountPlacement(context: FeatureContext): void {
  closeActiveDrawer();
  if (activeLease) {
    activeLease.dispose();
    activeLease = undefined;
  }

  const targetDoc = context.uiAdapter?.contentDocument ?? document;
  const hostDoc = context.uiAdapter?.hostDocument ?? targetDoc;
  const win = targetDoc.defaultView ?? window;
  const currentUrl = context.url || location.href;

  activeLease = createNetSuitePlacementLease({
    anchorId: 'record.actions',
    ownerId: 'active-scripts-hud',
    placement: 'after',
    priority: 25,
    context: () => resolveNetSuitePageContext(targetDoc, { hostUrl: currentUrl }),
    createElement: (doc) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'nsp-active-scripts-hud-btn';
      button.setAttribute('data-nsp-injected', OWNER);
      button.setAttribute('data-testid', 'active-scripts-hud-trigger');
      button.setAttribute('aria-label', 'Open Active Scripts and Workflows HUD');
      button.title = 'Active Scripts & Workflows HUD (Client Scripts, User Events, Workflows)';

      button.style.display = 'inline-flex';
      button.style.alignItems = 'center';
      button.style.gap = '5px';
      button.style.padding = '4px 9px';
      button.style.margin = '0 4px';
      button.style.height = '28px';
      button.style.background = '#ffffff';
      button.style.border = '1px solid #d8e2e6';
      button.style.borderRadius = '4px';
      button.style.color = '#2f6678';
      button.style.fontSize = '12px';
      button.style.fontWeight = '600';
      button.style.cursor = 'pointer';
      button.style.verticalAlign = 'middle';
      button.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

      const icon = createSvgIcon(doc, 'script', { size: 14 });
      const label = doc.createElement('span');
      label.textContent = 'Scripts HUD';

      button.append(icon, label);

      button.addEventListener('mouseenter', () => {
        button.style.background = '#f0f5f7';
        button.style.borderColor = '#2f6678';
      });
      button.addEventListener('mouseleave', () => {
        button.style.background = '#ffffff';
        button.style.borderColor = '#d8e2e6';
      });

      button.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openScriptsHudDrawer(hostDoc, targetDoc, win, context);
      });

      return button;
    },
    signal: context.scope?.signal,
    onAvailability: (availability) => {
      if (availability === 'available') context.reportState?.('running');
      else if (availability === 'unsupported') context.reportState?.('not-applicable');
    },
  });

  const lease = activeLease;
  context.scope?.add(() => {
    const drawer = activeDrawer;
    if (drawer && drawer.scope === context.scope) drawer.dispose();
    lease.dispose();
    if (activeLease === lease) {
      activeLease = undefined;
    }
  });
}

export const entry: FeatureEntry = {
  onEnable: mountPlacement,
  onPageLoad: mountPlacement,
  onDisable() {
    closeActiveDrawer();
    if (activeLease) {
      activeLease.dispose();
      activeLease = undefined;
    }
  },
  async renderPanel(container: HTMLElement, context: FeatureContext, _helpers: FeaturePanelHelpers) {
    container.innerHTML = '';
    const ownerDoc = container.ownerDocument;
    const targetDoc = context.uiAdapter?.contentDocument ?? ownerDoc;
    const win = targetDoc.defaultView ?? window;

    const mount = ownerDoc.createElement('div'); container.append(mount);
    let hud: ReturnType<typeof mountHud> | undefined;
    hud = mountHud(mount, context, targetDoc, win, () => { hud?.dispose(); _helpers.close?.(); });
    context.scope?.add(hud.dispose);
    await hud.load();
  },
};

export default entry;
