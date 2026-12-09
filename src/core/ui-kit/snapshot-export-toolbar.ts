import { copyTextToClipboard } from '../dom/clipboard';
import { appendGoogleSheetsButton } from '../export/google-sheets-stream';
import type { LifecycleScope } from '../lifecycle-scope';
import type { IconName } from '../icons/icon-registry';
import { subscribeToLocale, t } from '../../ui/i18n';
import { createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from './redwood-primitives';

export interface SnapshotExportAction {
  key: string;
  label: string;
  icon: IconName;
  text: () => string;
}

/** Owned, manual snapshot exports. No request data is sent to a third party. */
export function appendSnapshotExportToolbar(
  parent: HTMLElement,
  scope: LifecycleScope,
  isCurrent: () => boolean,
  actions: readonly SnapshotExportAction[],
  table: () => { headers: readonly string[]; rows: readonly (readonly unknown[])[] },
  signal: AbortSignal = scope.signal,
): HTMLElement {
  const doc = parent.ownerDocument;
  const toolbar = doc.createElement('div');
  toolbar.className = 'nsp-inspection-panel__toolbar nsp-snapshot-export-toolbar';
  const style = doc.createElement('style');
  style.textContent = `
    .nsp-snapshot-export-toolbar .nsp-rds-button[data-variant="ghost"] { background: transparent; border-color: transparent; color: var(--nsp-rds-text-primary); }
    .nsp-snapshot-export-toolbar .nsp-rds-button:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: -2px; }
  `;
  toolbar.append(style);
  const status = createRedwoodStatus(doc);
  status.element.hidden = true;
  let state: 'idle' | 'busy' | 'success' | 'error' = 'idle';
  let clipboardBusy = false;
  let sheetsButton: HTMLButtonElement | undefined;
  const buttons = actions.map((action) => {
    const button = createRedwoodButton(doc, { label: t(action.key, action.label), icon: action.icon, variant: 'ghost' });
    scope.listen(button, 'click', () => {
      if (clipboardBusy || signal.aborted || scope.signal.aborted || !toolbar.isConnected || !isCurrent()) return;
      clipboardBusy = true;
      state = 'busy'; update();
      void (async () => {
        try {
          await copyTextToClipboard(action.text(), doc, { signal, timeoutMs: 5000, allowFallback: false });
          if (!signal.aborted && !scope.signal.aborted && toolbar.isConnected && isCurrent()) state = 'success';
        } catch {
          if (!signal.aborted && !scope.signal.aborted && toolbar.isConnected && isCurrent()) state = 'error';
        }
        clipboardBusy = false;
        if (!signal.aborted && !scope.signal.aborted && toolbar.isConnected && isCurrent()) update();
      })();
    });
    toolbar.append(button);
    return button;
  });
  const update = () => {
    buttons.forEach((button, index) => {
      setRedwoodButtonLabel(button, t(actions[index].key, actions[index].label));
      button.disabled = clipboardBusy || signal.aborted || scope.signal.aborted;
      button.setAttribute('aria-busy', String(clipboardBusy));
    });
    status.setText(state === 'busy' ? t('copyInProgress', 'Copying…')
      : state === 'success' ? t('snapshotExportCopied', 'Copied to clipboard.')
        : state === 'error' ? t('snapshotExportFailed', 'Copy failed. Try again.') : '');
    status.setTone(state === 'error' ? 'danger' : 'neutral');
    status.element.hidden = state === 'idle';
    if (sheetsButton) sheetsButton.disabled = clipboardBusy || signal.aborted || scope.signal.aborted;
  };
  scope.add(subscribeToLocale(update));
  scope.listen(signal, 'abort', update);
  scope.add(() => { buttons.forEach((button) => { button.disabled = true; }); });
  sheetsButton = appendGoogleSheetsButton(toolbar, table, false, undefined, { scope, signal, isCurrent,
    busy: { isBusy: () => clipboardBusy, setBusy: (value) => { clipboardBusy = value; update(); } } });
  toolbar.append(status.element);
  parent.append(toolbar);
  return toolbar;
}
