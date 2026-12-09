import type { FeatureContext } from '../feature-contract';
import { isKnownRecordEditRoute } from './record-action-route';

export const EDIT_AND_SAVE_STORAGE_KEY = 'nsp_edit_and_save_flow';
export const EDIT_AND_SAVE_MAX_AGE_MS = 60_000;

export interface EditAndSavePendingFlow {
  recordId: string;
  timestamp: number;
  url?: string;
}

export interface ExecuteEditAndSaveResult {
  message: string;
  ok: boolean;
  phase: 'saved' | 'save-delegated' | 'navigating-to-edit' | 'error';
}

const EDIT_BUTTON_SELECTORS = [
  '#edit',
  '#btn_secondaryedit',
  '#tbl_edit',
  'input[id="edit"]',
  'input[name="edit"]',
  'button[id="edit"]',
  'button[data-automation-id="button-edit"]',
  'button[data-automation-id="header-action-edit"]',
  'oj-button#edit',
  'oj-button[data-automation-id="button-edit"]',
  'oj-button[data-automation-id="header-action-edit"]',
  '.uir-page-title-buttons #edit',
  '.uir-page-title-secondary-actions #edit',
  '#tbl_secondaryedit',
];

const SAVE_BUTTON_SELECTORS = [
  '#submitter',
  '#btn_multibutton_submitter',
  '#btn_secondarysubmitter',
  '#secondarysubmitter',
  '#tbl_submitter',
  'input[id="submitter"]',
  'input[name="submitter"]',
  'button[id="submitter"]',
  'button[data-automation-id="button-save"]',
  'button[data-automation-id="header-action-save"]',
  'oj-button#submitter',
  'oj-button[data-automation-id="button-save"]',
  'oj-button[data-automation-id="header-action-save"]',
  '[data-automation-id="footer-actions"] button#footer-save',
  '.uir-page-title-buttons #submitter',
  '#tbl_secondarysubmitter',
];

function isUsableElement(element: HTMLElement): boolean {
  try {
    if (!element.isConnected || !element.matches('button, input[type="button"], input[type="submit"], a, oj-button')) return false;
    if (element.closest('[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot]')) return false;
    const owner = element.ownerDocument.defaultView;
    if (!owner) return false;
    for (let node: HTMLElement | null = element; node; node = node.parentElement) {
      if (node.hasAttribute('disabled') || node.hidden || node.getAttribute('aria-disabled') === 'true'
        || node.getAttribute('aria-hidden') === 'true') return false;
      const style = owner.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    }
    return true;
  } catch { return false; }
}

function nativeActionLabel(element: HTMLElement): string {
  return (element.getAttribute('aria-label') || (element.tagName === 'INPUT'
    ? (element as HTMLInputElement).value : element.textContent) || element.title || '').trim();
}

function matchesNativeAction(element: HTMLElement, action: 'edit' | 'save', identified: boolean): boolean {
  if (!isUsableElement(element)) return false;
  const label = nativeActionLabel(element);
  // Specific native identifiers can identify an unlabelled control. A different
  // visible/accessibility label is conflicting evidence, never a fallback.
  return label ? (action === 'edit' ? /^(edit|modifier)$/i : /^(save|enregistrer)$/i).test(label) : identified;
}

export function resolveRecordDocument(root: ParentNode = document): Document {
  const doc = 'nodeType' in root && root.nodeType === Node.DOCUMENT_NODE
    ? (root as Document)
    : root.ownerDocument ?? document;
  const iframe = doc.querySelector<HTMLIFrameElement>('iframe#classicIframe');
  if (iframe?.contentDocument?.body) {
    return iframe.contentDocument;
  }
  return doc;
}

export function findNativeEditButton(root: ParentNode = document): HTMLElement | undefined {
  const hostDoc = 'nodeType' in root && root.nodeType === Node.DOCUMENT_NODE
    ? (root as Document)
    : root.ownerDocument ?? document;
  const targetDoc = resolveRecordDocument(root);
  const docsToSearch = targetDoc === hostDoc ? [targetDoc] : [targetDoc, hostDoc];

  for (const doc of docsToSearch) {
    for (const selector of EDIT_BUTTON_SELECTORS) {
      const candidates = doc.querySelectorAll<HTMLElement>(selector);
      for (const candidate of candidates) {
        if (matchesNativeAction(candidate, 'edit', true)) return candidate;
      }
    }

    const actionContainers = doc.querySelectorAll<HTMLElement>(
      '[data-automation-id="header-actions"], [data-testid="record-actions"], .uir-header-buttons, .uir-page-title-buttons'
    );
    for (const container of actionContainers) {
      const buttons = container.querySelectorAll<HTMLElement>('button, a, input[type="button"], oj-button');
      for (const button of buttons) {
        if (matchesNativeAction(button, 'edit', false)) return button;
      }
    }
  }

  return undefined;
}

export function findNativeSaveButton(root: ParentNode = document): HTMLElement | undefined {
  const hostDoc = 'nodeType' in root && root.nodeType === Node.DOCUMENT_NODE
    ? (root as Document)
    : root.ownerDocument ?? document;
  const targetDoc = resolveRecordDocument(root);
  const docsToSearch = targetDoc === hostDoc ? [targetDoc] : [targetDoc, hostDoc];

  for (const doc of docsToSearch) {
    for (const selector of SAVE_BUTTON_SELECTORS) {
      const candidates = doc.querySelectorAll<HTMLElement>(selector);
      for (const candidate of candidates) {
        if (matchesNativeAction(candidate, 'save', true)) return candidate;
      }
    }

    const actionContainers = doc.querySelectorAll<HTMLElement>(
      '[data-automation-id="header-actions"], [data-testid="record-actions"], [data-automation-id="footer-actions"], .uir-header-buttons, .uir-page-title-buttons'
    );
    for (const container of actionContainers) {
      const buttons = container.querySelectorAll<HTMLElement>('button, a, input[type="button"], oj-button');
      for (const button of buttons) {
        if (matchesNativeAction(button, 'save', false)) return button;
      }
    }
  }

  return undefined;
}

export function isNetSuiteRecordInEditMode(urlLike: string, root: ParentNode = document): boolean {
  if (isKnownRecordEditRoute(urlLike)) return true;
  return Boolean(findNativeSaveButton(root));
}

export function hasPendingRecordEditSave(root: ParentNode = document): boolean {
  try {
    const hostDoc = 'nodeType' in root && root.nodeType === Node.DOCUMENT_NODE
      ? (root as Document)
      : root.ownerDocument ?? document;
    const owner = hostDoc.defaultView;
    const raw = owner?.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (parsed?.schemaVersion !== 2) return false;
    if (typeof parsed?.expiresAt === 'number' && parsed.expiresAt <= Date.now()) return false;
    return typeof parsed?.token === 'string' && parsed.token.length > 0;
  } catch {
    return false;
  }
}


/** Current Edit + Save command: stored-record API resave, view pages only. */
export async function executeRecordBackendResave(context: FeatureContext): Promise<ExecuteEditAndSaveResult> {
  const { performRecordEditAndSave } = await import('./record-edit-save-action');
  return performRecordEditAndSave(context, undefined, 'api');
}

export async function executeRecordEditAndSave(
  context: FeatureContext,
  _root: ParentNode = document,
): Promise<ExecuteEditAndSaveResult> {
  const { performRecordEditAndSave } = await import('./record-edit-save-action');
  return performRecordEditAndSave(context);
}

/** @deprecated Unbound page markers never authorize a native Save. The write
 * owner's scoped installer handles V2 continuations through extension authority. */
export function checkAndResumePendingEditAndSave(root: Document = document,
  _options: { maxWaitMs?: number; pollIntervalMs?: number; onSaveTriggered?: (button: HTMLElement) => void } = {}): boolean {
  const owner = root.defaultView;
  try {
    const raw = owner?.sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY);
    if (raw && JSON.parse(raw)?.schemaVersion !== 2) owner?.sessionStorage.removeItem(EDIT_AND_SAVE_STORAGE_KEY);
  } catch { try { owner?.sessionStorage.removeItem(EDIT_AND_SAVE_STORAGE_KEY); } catch {} }
  return false;
}
