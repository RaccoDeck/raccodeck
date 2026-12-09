import { createSvgIcon } from '../../core/icons/svg-icon';
import { t } from '../../ui/i18n';

export interface ScriptNoteRangeProbeUi {
  dispose: () => void;
  setBusy: (busy: boolean, status: string) => void;
  setTerminal: (status: string) => void;
}

export function mountScriptNoteRangeProbeUi(
  dataContainer: HTMLElement,
  run: () => void,
): ScriptNoteRangeProbeUi | undefined {
  if (dataContainer.parentElement?.querySelector('[data-nsp-script-note-range-probe]')) return undefined;
  const doc = dataContainer.ownerDocument;
  const host = doc.createElement('div');
  host.setAttribute('data-nsp-script-note-range-probe', '1');
  host.setAttribute('data-nsp-injected', 'true');
  const button = doc.createElement('button');
  button.type = 'button';
  button.dataset.testid = 'script-note-range-probe';
  button.setAttribute('aria-label', t('scriptNoteRangeProbeAction', 'Probe next native range'));
  button.append(createSvgIcon(doc, 'refresh', { size: 14 }), doc.createTextNode(` ${t('scriptNoteRangeProbeAction', 'Probe next native range')}`));
  const status = doc.createElement('span');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
  status.textContent = t('scriptNoteRangeProbeExperimental', 'Experimental one-action probe.');
  button.addEventListener('click', run);
  host.append(button, status);
  dataContainer.after(host);
  return {
    dispose: () => { button.removeEventListener('click', run); host.remove(); },
    setBusy: (busy, message) => { button.disabled = busy; button.setAttribute('aria-busy', String(busy)); status.textContent = message; },
    setTerminal: (message) => { button.disabled = true; button.setAttribute('aria-busy', 'false'); status.textContent = message; },
  };
}
