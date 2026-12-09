import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { ensureDocumentStyle } from '../../core/dom/styles';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { getNetSuiteContentDocument as getDocument } from '../../core/netsuite/content-document';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { formatPreservedPdfSource } from './pdf-source-formatting';
import { readAdvancedPdfEditorSnapshots } from '../../core/page-bridge/page-bridge';
import { runRecordWriteOperation } from '../../core/page-bridge/page-write-runner';
import { advancedPdfEditorContentHash, type AdvancedPdfEditorSnapshot } from '../../core/page-bridge/advanced-pdf-editor';
import { pdfReplacementPayload, registerPdfReplacementLease, type AdvancedPdfReplacementOperation } from '../../core/write/advanced-pdf-replacement-lease';
import { beginHighRiskAction, completeHighRiskAction } from '../../core/storage/write-power-mode';
import { sha256JsonAuditHash } from '../../core/security/hash';
import { stringIdRoleSignature } from '../../core/write/automated-string-id-lease';
import { t } from '../../ui/i18n';
import { copyTextToClipboard } from '../../core/dom/clipboard';

export interface PdfFormatResult {
  formatted: string;
  isValidXml: boolean;
  linesChanged: number;
  original: string;
  syntaxWarnings: string[];
}

export interface AdvancedPdfFormatterSettings {
  formatFreeMarkerDirectives?: boolean;
  indentSize?: number;
  [key: string]: unknown;
}

const BUTTON_ID = 'nsp-pdf-formatter-diff-btn';
const MODAL_ID = 'nsp-pdf-formatter-diff-modal';
const STYLE_ID = 'nsp-pdf-formatter-diff-style';
const activeOverlays = new WeakMap<Document, OverlayLease>();
const installations = new WeakMap<Document, AbortController>();
const modalControllers = new WeakMap<Document, AbortController>();
interface PdfModalTarget { snapshot: AdvancedPdfEditorSnapshot; templateId: string; url: string; current: () => boolean; }

export function isAdvancedPdfEditorPage(urlLike: string): boolean {
  try {
    const url = new URL(urlLike, location.href);
    if (!isNetSuiteHostname(url.hostname)) return false;
    const path = url.pathname.toLowerCase();
    return (
      path.includes('custtmpl.nl') ||
      path.includes('advpdfeditor.nl') ||
      path.includes('template.nl')
    );
  } catch {
    return false;
  }
}

export function formatAdvancedPdfTemplate(source: string, indentSize = 2): PdfFormatResult {
  return formatPreservedPdfSource(source, indentSize);
}

export function computeUnifiedDiff(original: string, formatted: string): string {
  const orig = original.split('\n');
  const form = formatted.split('\n');
  const diffLines: string[] = [];

  const max = Math.max(orig.length, form.length);
  for (let i = 0; i < max; i++) {
    const o = orig[i];
    const f = form[i];
    if (o === f) {
      diffLines.push(` ${o ?? ''}`);
    } else {
      if (o !== undefined) diffLines.push(`-${o}`);
      if (f !== undefined) diffLines.push(`+${f}`);
    }
  }

  return diffLines.join('\n');
}

function ensureAdvancedPdfFormatterDiffStyles(doc: Document): void {
  ensureDocumentStyle(doc, STYLE_ID, `
    /* ========================================================================== */
    /* 1. Base / Common Styles (Structural)                                       */
    /* ========================================================================== */
    #${BUTTON_ID} {
      background: #faf5ff;
      border: 1px solid #9333ea;
      border-radius: 4px;
      color: #7e22ce;
      cursor: pointer;
      font: inherit;
      font-weight: 600;
      margin-left: 8px;
      padding: 4px 10px;
    }
    #${BUTTON_ID}:hover {
      background: #f3e8ff;
    }
    #${MODAL_ID} {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      box-shadow: 0 20px 45px rgba(15, 23, 42, 0.25);
      color: #1e293b;
      display: flex;
      flex-direction: column;
      font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      max-height: min(760px, 88vh);
      min-width: min(920px, calc(100vw - 40px));
      padding: 16px;
      position: relative;
    }
    #${MODAL_ID} * { box-sizing: border-box; }
    #${MODAL_ID} .nsp-diff-header {
      align-items: center;
      border-bottom: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      margin-bottom: 12px;
      padding-bottom: 8px;
    }
    #${MODAL_ID} .nsp-diff-title { font-size: 16px; font-weight: 700; }
    #${MODAL_ID} .nsp-diff-toolbar {
      display: flex;
      gap: 6px;
      margin-bottom: 12px;
    }
    #${MODAL_ID} .nsp-diff-container {
      background: #0f172a;
      border-radius: 6px;
      color: #e2e8f0;
      flex: 1;
      font-family: Consolas, Monaco, monospace;
      font-size: 12px;
      max-height: 480px;
      overflow: auto;
      padding: 12px;
      white-space: pre-wrap;
    }
    #${MODAL_ID} .nsp-diff-add { color: #4ade80; background: rgba(74, 222, 128, 0.1); display: block; }
    #${MODAL_ID} .nsp-diff-del { color: #f87171; background: rgba(248, 113, 113, 0.1); display: block; }
    #${MODAL_ID} .nsp-diff-same { color: #94a3b8; display: block; }

    /* ========================================================================== */
    /* 2. Classic NetSuite Theme Overrides                                        */
    /* ========================================================================== */
    body.uir-classic #${MODAL_ID} {
      border-color: #cbd5e1;
      font-family: Arial, Helvetica, sans-serif;
    }

    /* ========================================================================== */
    /* 3. Redwood NetSuite Theme Overrides                                        */
    /* ========================================================================== */
    body.ns-redwood #${MODAL_ID},
    [data-theme="redwood"] #${MODAL_ID} {
      border-radius: 10px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
    }

    /* ========================================================================== */
    /* 4. NetSuite Next / SuiteExperience Overrides                              */
    /* ========================================================================== */
    body.ns-next #${MODAL_ID},
    [data-theme="next"] #${MODAL_ID} {
      border-radius: 6px;
    }
  `);
}

export function closePdfDiffModal(doc: Document = document): void {
  modalControllers.get(doc)?.abort(); modalControllers.delete(doc);
  activeOverlays.get(doc)?.release();
  activeOverlays.delete(doc);
  doc.getElementById(MODAL_ID)?.remove();
}

export function renderPdfDiffModal(
  doc: Document = document,
  result: PdfFormatResult,
  settings: AdvancedPdfFormatterSettings = {},
  target?: PdfModalTarget,
): HTMLElement {
  closePdfDiffModal(doc);
  ensureAdvancedPdfFormatterDiffStyles(doc);

  const overlay = claimOverlay({
    document: doc,
    owner: 'advanced-pdf-formatter-diff',
    slot: 'modal',
    layer: OVERLAY_LAYER.modal,
    lane: OVERLAY_LANE.free,
  });
  activeOverlays.set(doc, overlay);
  overlay.host.style.inset = '40px auto auto 50%';
  overlay.host.style.transform = 'translateX(-50%)';

  const modal = doc.createElement('section');
  const controller = new AbortController(); modalControllers.set(doc, controller);
  const current = () => !controller.signal.aborted && modalControllers.get(doc) === controller && modal.isConnected && (!target || target.current());
  modal.id = MODAL_ID;
  modal.setAttribute('aria-label', 'Advanced PDF Formatter & Diff Modal');

  const header = doc.createElement('div');
  header.className = 'nsp-diff-header';
  const title = doc.createElement('div');
  title.className = 'nsp-diff-title';
  title.textContent = `Advanced PDF Template Formatter (${result.linesChanged} lines modified)`;

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Close';
  closeBtn.addEventListener('click', () => closePdfDiffModal(doc));
  header.append(title, closeBtn);

  const toolbar = doc.createElement('div');
  toolbar.className = 'nsp-diff-toolbar';

  const copyFormattedBtn = doc.createElement('button');
  copyFormattedBtn.type = 'button';
  copyFormattedBtn.textContent = 'Copy Formatted Code';
  async function copy(button: HTMLButtonElement, value: string) {
    if (!current() || button.disabled) return;
    button.disabled = true;
    try { await copyTextToClipboard(value, doc, { signal: controller.signal, timeoutMs: 5000, allowFallback: false });
      if (current()) button.textContent = t('advancedPdfFormatterCopyConfirmed', 'Copied to clipboard.');
    } catch { if (current()) button.textContent = t('advancedPdfFormatterCopyFailed', 'Clipboard copy failed.'); }
    finally { if (current()) button.disabled = false; }
  }
  copyFormattedBtn.addEventListener('click', () => { void copy(copyFormattedBtn, result.formatted); });

  const copyDiffBtn = doc.createElement('button');
  copyDiffBtn.type = 'button';
  copyDiffBtn.textContent = 'Copy Diff';
  copyDiffBtn.addEventListener('click', () => { void copy(copyDiffBtn, computeUnifiedDiff(result.original, result.formatted)); });

  const applyBtn = doc.createElement('button');
  applyBtn.dataset.testid = 'advanced-pdf-apply';
  applyBtn.type = 'button';
  applyBtn.textContent = 'Apply to Template Editor';
  applyBtn.disabled = !target;
  const status = doc.createElement('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  if (!target) status.textContent = t('advancedPdfFormatterUnavailable', 'A unique supported native editor is required. Apply is unavailable.');
  let busy = false;
  applyBtn.addEventListener('click', () => { void (async () => {
    if (!target || busy || !current()) return; busy = true; applyBtn.disabled = true;
    const lease = registerPdfReplacementLease(modal, controller.signal, current, target.url);
    if (!lease) { if (current()) status.textContent = t('advancedPdfFormatterUnavailable', 'A unique supported native editor is required. Apply is unavailable.'); busy = false; return; }
    let intent: Awaited<ReturnType<typeof beginHighRiskAction>> | undefined;
    try {
      const payload = pdfReplacementPayload({ ...target.snapshot, templateId: target.templateId, source: result.original, replacement: result.formatted });
      const payloadHash = sha256JsonAuditHash(payload);
      intent = await beginHighRiskAction({ featureId: 'advanced-pdf-formatter-diff', actionId: 'apply-formatted-source', operation: 'advancedPdfEditorReplace', riskLevel: 'write',
        pageUrl: target.url, targetUrl: target.url, role: lease.auditRole, target: `template:${target.templateId}:${target.snapshot.editorKey}`,
        safeguards: { backup: { state: 'not-created', hash: 'not-applicable' }, dryRun: false, payload: { hash: payloadHash, marker: lease.leaseId } } });
      const operation: AdvancedPdfReplacementOperation = { kind: 'advancedPdfEditorReplace', phase: 'execute', leaseId: lease.leaseId, issuedAt: lease.issuedAt, expiresAt: lease.expiresAt, intentId: intent.id,
        url: target.url, role: lease.role, auditRole: lease.auditRole, ...payload, sourceHash: advancedPdfEditorContentHash(result.original), replacementHash: advancedPdfEditorContentHash(result.formatted), payloadHash };
      const response = current() ? await runRecordWriteOperation(operation, Math.max(1, lease.expiresAt - Date.now())) : { ok: false as const, error: t('advancedPdfFormatterModalChanged', 'PDF modal changed before dispatch.') };
      const applied = response.ok && 'kind' in response.data && response.data.kind === 'advancedPdfEditorReplace' && response.data.phase === 'execute' && response.data.outcome === 'applied';
      let finalized = false;
      try { await completeHighRiskAction(intent, { status: applied ? 'success' : 'error', result: applied ? 'Native PDF source replaced and exact poststate confirmed; not saved.' : response.ok ? 'Native PDF replacement not confirmed.' : response.error }); finalized = true; }
      catch { /* Effect and terminal audit persistence remain distinct. */ }
      if (current()) status.textContent = applied
        ? finalized ? t('advancedPdfFormatterApplied', 'Native source replaced and confirmed. The template has not been saved.') : t('advancedPdfFormatterAuditPending', 'Source replaced and confirmed; final audit persistence is unconfirmed. The template has not been saved.')
        : t('advancedPdfFormatterApplyUnconfirmed', 'Replacement was not confirmed. A native effect may already have happened; no retry or rollback was performed.');
    } catch { if (current()) status.textContent = intent
      ? t('advancedPdfFormatterApplyUnconfirmed', 'Replacement was not confirmed. A native effect may already have happened; no retry or rollback was performed.')
      : t('advancedPdfFormatterIntentFailed', 'The required audit intent could not be recorded. No replacement was dispatched.'); }
    finally { lease.revoke(); busy = false; if (current()) applyBtn.disabled = false; }
  })(); });

  toolbar.append(copyFormattedBtn, copyDiffBtn, applyBtn);

  const container = doc.createElement('div');
  container.className = 'nsp-diff-container';

  const diffText = computeUnifiedDiff(result.original, result.formatted);
  for (const line of diffText.split('\n')) {
    const span = doc.createElement('span');
    if (line.startsWith('+')) span.className = 'nsp-diff-add';
    else if (line.startsWith('-')) span.className = 'nsp-diff-del';
    else span.className = 'nsp-diff-same';
    span.textContent = line;
    container.append(span);
  }

  modal.append(header, toolbar, status, container);
  overlay.host.append(modal);
  return modal;
}

export function mountPdfFormatterButton(root: ParentNode = document, settings: AdvancedPdfFormatterSettings = {}, context?: FeatureContext): void {
  const doc = getDocument(root);
  if (doc.getElementById(BUTTON_ID)) return;
  const installation = new AbortController(); installations.get(doc)?.abort(); installations.set(doc, installation);
  context?.scope?.add(() => { if (installations.get(doc) === installation) cleanupPdfFormatterDiff(doc); });

  const target = doc.querySelector<HTMLElement>('#div__title, .uir-page-title, .uir-record-name, h1, .uir-button-bar');
  if (!target) return;

  ensureAdvancedPdfFormatterDiffStyles(doc);
  const btn = doc.createElement('button');
  btn.id = BUTTON_ID;
  btn.type = 'button';
  btn.replaceChildren(
    createSvgIcon(doc, 'file-diff', { size: 14 }),
    doc.createTextNode(' Format Template & Diff')
  );
  btn.addEventListener('click', () => { void (async () => {
    if (btn.disabled) return; btn.disabled = true;
    const url = doc.defaultView?.location.href ?? '', pageRoot = doc.documentElement, role = stringIdRoleSignature();
    const current = () => !installation.signal.aborted && installations.get(doc) === installation && btn.isConnected && doc === document && doc.documentElement === pageRoot && location.href === url && stringIdRoleSignature() === role;
    try {
      if (!current()) return;
      const templateId = new URL(url).searchParams.get('id') ?? '';
      const response = await readAdvancedPdfEditorSnapshots(templateId);
      if (!current()) return;
      if (!response.ok || response.data.snapshots.length !== 1) { btn.title = t('advancedPdfFormatterUnavailable', 'A unique supported native editor is required. Apply is unavailable.'); return; }
      const snapshot = response.data.snapshots[0];
      renderPdfDiffModal(doc, formatAdvancedPdfTemplate(snapshot.value, settings.indentSize ?? 2), settings, { snapshot, templateId, url, current });
    } finally { if (current()) btn.disabled = false; }
  })(); });

  target.append(btn);
}

export function cleanupPdfFormatterDiff(root: ParentNode = document): void {
  const doc = getDocument(root);
  installations.get(doc)?.abort(); installations.delete(doc);
  doc.getElementById(BUTTON_ID)?.remove();
  doc.getElementById(STYLE_ID)?.remove();
  closePdfDiffModal(doc);
}

const entry: FeatureEntry = {
  onDisable(context) {
    cleanupPdfFormatterDiff(context.uiAdapter?.contentDocument ?? document);
  },
  onEnable(context) {
    if (isAdvancedPdfEditorPage(context.url)) {
      mountPdfFormatterButton(context.uiAdapter?.contentDocument ?? document, context.settings as AdvancedPdfFormatterSettings, context);
    }
  },
  onPageLoad(context) {
    if (isAdvancedPdfEditorPage(context.url)) {
      mountPdfFormatterButton(context.uiAdapter?.contentDocument ?? document, context.settings as AdvancedPdfFormatterSettings, context);
    }
  },
};

export default entry;
