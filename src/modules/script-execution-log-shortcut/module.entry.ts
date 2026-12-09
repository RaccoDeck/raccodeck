import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { buildScriptExecutionLogUrl } from '../../core/netsuite/script-pages';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createNetSuiteButton } from '../../core/ui-kit/netsuite-button';
import { acquireScriptLogControls, type ScriptLogControlsLease } from '../../core/netsuite/script-log-controls';
import { t } from '../../ui/i18n';

const BUTTON_ID = 'nsp-script-execution-log-shortcut';
let unsubscribeMutations: (() => void) | undefined;
let activeDocument: Document | undefined;
let activeUrl = '';
let controlsLease: ScriptLogControlsLease | undefined;

function isScriptPage(urlLike: string): boolean {
  try {
    const path = new URL(urlLike).pathname.toLowerCase();
    return (
      path.endsWith('/app/common/scripting/script.nl') ||
      path.endsWith('/app/common/scripting/scriptrecord.nl') ||
      path.endsWith('/app/common/scripting/scriptdeployment.nl')
    );
  } catch {
    return false;
  }
}

function getOwnerDocument(root: ParentNode): Document {
  return 'nodeType' in root && root.nodeType === 9
    ? root as Document
    : root.ownerDocument ?? document;
}

function openLogArchive(root: ParentNode, urlLike: string): void {
  const result = buildScriptExecutionLogUrl(urlLike, root);
  if (!result.context.scriptId) return;

  (getOwnerDocument(root).defaultView ?? window).open(result.url, '_blank', 'noopener');
}

export function insertScriptExecutionLogButton(root: ParentNode = document, urlLike = location.href): boolean {
  if (!isScriptPage(urlLike)) return false;
  if (controlsLease?.isCurrent() && root.contains(controlsLease.container)
    && controlsLease.container.querySelector(`#${BUTTON_ID}`)) return true;

  controlsLease?.dispose();
  controlsLease = undefined;

  const result = buildScriptExecutionLogUrl(urlLike, root);
  const ownerDocument = getOwnerDocument(root);
  // A scoped caller must contain the complete verified native Script form.
  const form = ownerDocument.querySelector('#scriptnote_main_form');
  if (!form || !root.contains(form)) return false;
  controlsLease = acquireScriptLogControls(ownerDocument, 'shortcut') ?? undefined;
  if (!controlsLease) return false;
  const button = createNetSuiteButton({
    id: BUTTON_ID,
    label: t('scriptExecutionLogShortcutLabel', 'Script Execution Log'),
    title: result.context.scriptId ? t('scriptExecutionLogShortcutOpen', 'Open Script Execution Log in a new tab') : t('scriptExecutionLogShortcutMissingId', 'Script ID not found on this page'),
    disabled: !result.context.scriptId,
  }, ownerDocument);
  button.addEventListener('click', () => openLogArchive(root, urlLike));
  button.style.cssText = 'max-width:100%;white-space:normal;overflow-wrap:anywhere;';
  controlsLease.container.append(button);
  return true;
}

function refresh(): void {
  if (activeDocument) insertScriptExecutionLogButton(activeDocument, activeUrl);
}

function cleanup(): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  controlsLease?.dispose();
  controlsLease = undefined;
  activeDocument = undefined;
  activeUrl = '';
}

function startScriptExecutionLogShortcut(context: FeatureContext): void {
  cleanup();
  activeDocument = context.uiAdapter?.contentDocument ?? document;
  activeUrl = context.url;
  refresh();
  unsubscribeMutations = subscribeDomMutations(
    'script-execution-log-shortcut',
    refresh,
    activeDocument.documentElement,
  );
}

const entry: FeatureEntry = {
  onEnable: startScriptExecutionLogShortcut,
  onDisable: cleanup,
  onPageLoad: startScriptExecutionLogShortcut,
};

export default entry;
