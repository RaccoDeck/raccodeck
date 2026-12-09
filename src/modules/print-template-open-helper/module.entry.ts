import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createNetSuiteButton } from '../../core/ui-kit/netsuite-button';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';

const BUTTON_ID = 'nsp-print-template-open-helper';
interface ButtonRecord {
  button: HTMLButtonElement;
  wrapper: HTMLElement;
  widget: HTMLElement;
  ownsWidget: boolean;
  isCurrent: () => boolean;
  liveUrl: () => string;
}
const buttons = new Map<Document, ButtonRecord>();
let activeCleanup: (() => void) | undefined;

function isCustomFormPage(urlLike: string): boolean {
  try {
    return new URL(urlLike).pathname.toLowerCase().endsWith('/app/common/custom/custform.nl');
  } catch {
    return false;
  }
}

export function getPrintTemplateId(root: ParentNode = document): string | undefined {
  const selectors = [
    'select[name="advformlayout"]',
    'input[name="advformlayout"]',
    '#advformlayout',
    '#hddn_advformlayout',
  ];

  for (const selector of selectors) {
    const element = root.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
    const value = element?.value?.trim();
    if (value) return value;
  }

  return undefined;
}

export function buildPrintTemplateUrl(urlLike: string, templateId: string): string {
  const source = new URL(urlLike);
  const url = new URL('/app/common/custom/advancedprint/pdftemplate.nl', source.origin);
  const params = url.searchParams;
  params.set('id', templateId);
  params.set('nl', 'F');

  const transactionType = source.searchParams.get('tt');
  const printType = source.searchParams.get('ft');
  if (transactionType) params.set('tt', transactionType);
  if (printType) params.set('pt', printType);

  params.set('source', 'T');
  params.set('savedsearchid', '-1');
  params.set('rt', '');
  params.set('e', 'T');
  params.set('sc', '-90');
  return url.toString();
}

function isVisibleWrapper(element: HTMLElement): boolean {
  const view = element.ownerDocument.defaultView;
  let current: HTMLElement | null = element;
  while (current) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    const style = view?.getComputedStyle(current) ?? current.style;
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    current = current.parentElement;
  }
  return true;
}

function findWrapper(root: ParentNode): HTMLElement | null {
  const wrappers = Array.from(
    root.querySelectorAll<HTMLElement>('.uir-field-wrapper[data-field-name="advformlayout"], [data-field-name="advformlayout"]'),
  );
  return wrappers.find(isVisibleWrapper) ?? null;
}

function selectedControl(root: ParentNode): HTMLInputElement | HTMLSelectElement | null {
  return root.querySelector<HTMLInputElement | HTMLSelectElement>('select[name="advformlayout"], input[name="advformlayout"], #advformlayout, #hddn_advformlayout');
}

function removeOwnedButton(doc: Document, record: ButtonRecord): void {
  record.button.remove();
  if (record.ownsWidget && !record.widget.childNodes.length && record.widget.parentElement === record.wrapper
    && record.widget.className === 'uir-field-widget' && record.widget.getAttributeNames().length === 1) record.widget.remove();
  if (buttons.get(doc) === record) buttons.delete(doc);
}

export function insertPrintTemplateOpenButton(root: ParentNode = document, urlLike = location.href): boolean {
  if (!isCustomFormPage(urlLike)) return false;
  const wrapper = findWrapper(root);
  if (!wrapper) {
    const doc = root.nodeType === 9 ? root as Document : root.ownerDocument;
    const old = doc ? buttons.get(doc) : undefined;
    if (old && doc) removeOwnedButton(doc, old);
    return false;
  }
  const ownerDocument = wrapper.ownerDocument;
  const previous = buttons.get(ownerDocument);
  if (previous?.button.isConnected && previous.wrapper === wrapper) {
    previous.button.disabled = !(selectedControl(wrapper) ?? selectedControl(root))?.value.trim();
    return true;
  }
  if (previous) removeOwnedButton(ownerDocument, previous);
  if (root.querySelector(`#${BUTTON_ID}`)) return false;
  let widget = wrapper.querySelector<HTMLElement>('.uir-field-widget');
  const ownsWidget = !widget;
  if (!widget) {
    widget = ownerDocument.createElement('span');
    widget.className = 'uir-field-widget';
    wrapper.appendChild(widget);
  }

  const button = createNetSuiteButton({
    id: BUTTON_ID,
    label: 'Open template',
    title: 'Open selected advanced PDF/HTML template',
    disabled: !(selectedControl(wrapper) ?? selectedControl(root))?.value.trim(),
  }, ownerDocument);
  button.dataset.nspInjected = BUTTON_ID;
  const record: ButtonRecord = { button, wrapper, widget, ownsWidget,
    isCurrent: () => true, liveUrl: () => ownerDocument.location.href };
  buttons.set(ownerDocument, record);
  button.addEventListener('click', () => {
    if (buttons.get(ownerDocument) !== record || !record.isCurrent() || !button.isConnected
      || !wrapper.isConnected || findWrapper(root) !== wrapper || !isVisibleWrapper(wrapper)) return;
    const currentUrl = record.liveUrl();
    if (!isCustomFormPage(currentUrl)) return;
    const control = selectedControl(wrapper) ?? selectedControl(root);
    if (!control?.isConnected || !control.value.trim()) return;
    (ownerDocument.defaultView ?? window).open(buildPrintTemplateUrl(currentUrl, control.value.trim()), '_blank', 'noopener');
  });
  widget.appendChild(button);
  return true;
}

function cleanup(): void {
  activeCleanup?.();
}

function startPrintTemplateOpenHelper(context: FeatureContext): void {
  if (context.scope?.signal.aborted) return;
  cleanup();
  const target = resolveFeatureContentTarget(context, document, pathname => pathname.toLowerCase().endsWith('/app/common/custom/custform.nl'));
  const doc = target.contentDocument;
  const initialUrl = target.expectedUrl;
  let disposed = false;
  const isCurrent = () => !disposed && !context.scope?.signal.aborted
    && (!context.uiAdapter || context.uiAdapter.contentDocument === doc) && target.liveUrl() === initialUrl;
  const owned = new Set<ButtonRecord>();
  const refresh = () => {
    if (!isCurrent()) return;
    insertPrintTemplateOpenButton(doc, initialUrl);
    const record = buttons.get(doc);
    if (record) { record.isCurrent = isCurrent; record.liveUrl = target.liveUrl; owned.add(record); }
  };
  refresh();
  const unsubscribe = subscribeDomMutations(
    'print-template-open-helper',
    refresh,
    doc.documentElement,
    { attributeFilter: ['value', 'hidden', 'style', 'class'] },
  );
  doc.addEventListener('input', refresh); doc.addEventListener('change', refresh);
  const dispose = () => {
    if (disposed) return;
    disposed = true; unsubscribe();
    doc.removeEventListener('input', refresh); doc.removeEventListener('change', refresh);
    for (const record of owned) removeOwnedButton(doc, record);
    if (activeCleanup === dispose) activeCleanup = undefined;
  };
  activeCleanup = dispose; context.scope?.add(dispose);
}

const entry: FeatureEntry = {
  onEnable: startPrintTemplateOpenHelper,
  onDisable: cleanup,
  onPageLoad: startPrintTemplateOpenHelper,
};

export default entry;
