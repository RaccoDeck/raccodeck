import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getOwnerDocument } from '../../core/dom/document';
import { ensureDocumentStyle } from '../../core/dom/styles';
import { createSvgIcon } from '../../core/icons/svg-icon';

export const SCRIPT_DEBUGGER_PATH = '/app/common/scripting/scriptdebugger.nl';
const NOTICE_ID = 'nsp-debugger-21-notice';
const STYLE_ID = 'nsp-debugger-enhancer-styles';

export function isScriptDebuggerPage(urlLike: string): boolean {
  try {
    const parsed = new URL(urlLike);
    return parsed.pathname.toLowerCase().endsWith(SCRIPT_DEBUGGER_PATH);
  } catch {
    return false;
  }
}

export function getCurrentRuntimeVersion(root: ParentNode = document): string | null {
  const radio = root.querySelector<HTMLInputElement>('input[name="runtimeversion"]:checked');
  if (radio) return radio.value;

  const select = root.querySelector<HTMLSelectElement>('select[name="runtimeversion"]');
  if (select) return select.value;

  return null;
}

export function selectRuntimeVersion(root: ParentNode = document, version: '2.1' | '2.0' | '1.0'): boolean {
  const radio = root.querySelector<HTMLInputElement>(`input[name="runtimeversion"][value="${version}"]`);
  if (radio) {
    if (!radio.checked) {
      const allRadios = root.querySelectorAll<HTMLInputElement>('input[name="runtimeversion"]');
      for (const r of allRadios) {
        if (r !== radio) r.checked = false;
      }
      radio.checked = true;
      radio.dispatchEvent(new Event('change', { bubbles: true }));
      radio.dispatchEvent(new Event('click', { bubbles: true }));
    }
    return true;
  }

  const select = root.querySelector<HTMLSelectElement>('select[name="runtimeversion"]');
  if (select) {
    if (select.value !== version) {
      select.value = version;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  }

  return false;
}

export function findExecutionLogElements(root: ParentNode = document): HTMLElement[] {
  const selectors = [
    '#executionloglnk',
    '#tbl_executionlog',
    '#executionlog_wrapper',
    'td#executionlog_tab',
    'li[data-tab="executionlog"]',
    'a[data-tab="executionlog"]',
    '#scriptnotelnk',
    '#tbl_scriptnote',
  ];

  const elements = new Set<HTMLElement>();
  for (const selector of selectors) {
    root.querySelectorAll<HTMLElement>(selector).forEach((el) => elements.add(el));
  }

  // Also check for tabs containing "Execution Log" text
  const allTabs = Array.from(root.querySelectorAll<HTMLElement>('.uir-tab-item, .uir-tabs a, td.uir-tab-selectable, .n-w-tab'));
  for (const tab of allTabs) {
    if (tab.textContent?.toLowerCase().includes('execution log')) {
      elements.add(tab);
    }
  }

  return [...elements];
}

interface HiddenLogSnapshot {
  display: string; priority: string; applied: string; appliedPriority: string;
  marker: string | null;
}
const hiddenLogs = new Map<Document, Map<HTMLElement, HiddenLogSnapshot>>();

export function setExecutionLogVisibility(root: ParentNode = document, visible: boolean): void {
  const doc = getOwnerDocument(root);
  const owned = hiddenLogs.get(doc) ?? new Map<HTMLElement, HiddenLogSnapshot>();
  hiddenLogs.set(doc, owned);
  const elements = visible ? [...owned.keys()].filter((el) => root === doc || (root as Node).contains(el)) : findExecutionLogElements(root);
  for (const el of elements) {
    if (!visible) {
      if (owned.has(el)) continue;
      const display = el.style.getPropertyValue('display');
      const priority = el.style.getPropertyPriority('display');
      const marker = el.getAttribute('data-nsp-debugger-hidden');
      el.style.setProperty('display', 'none', priority);
      el.setAttribute('data-nsp-debugger-hidden', 'true');
      owned.set(el, { display, priority, marker, applied: el.style.getPropertyValue('display'), appliedPriority: el.style.getPropertyPriority('display') });
    } else {
      const previous = owned.get(el)!;
      if (el.style.getPropertyValue('display') === previous.applied && el.style.getPropertyPriority('display') === previous.appliedPriority) {
        if (previous.display) el.style.setProperty('display', previous.display, previous.priority);
        else el.style.removeProperty('display');
      }
      if (el.getAttribute('data-nsp-debugger-hidden') === 'true') {
        if (previous.marker === null) el.removeAttribute('data-nsp-debugger-hidden');
        else el.setAttribute('data-nsp-debugger-hidden', previous.marker);
      }
      owned.delete(el);
    }
  }
  if (!owned.size) hiddenLogs.delete(doc);
}

export function ensureNoticeBanner(doc: Document, visible: boolean): void {
  const existing = doc.getElementById(NOTICE_ID);
  if (!visible) {
    existing?.remove();
    return;
  }

  if (existing) return;

  const versionContainer = doc.querySelector('.uir-page-title, #body, form[name="main_form"]') || doc.body;
  if (!versionContainer) return;

  const notice = doc.createElement('div');
  notice.id = NOTICE_ID;
  notice.setAttribute('data-nsp-injected', 'script-debugger-enhancer');
  notice.style.cssText = `
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 6px 0;
    padding: 4px 10px;
    background: #fffbf0;
    border: 1px solid #fae19c;
    border-radius: 4px;
    font: 500 12px/1.3 "Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #7a4d00;
  `;

  const icon = createSvgIcon(doc, 'warning', { size: 14, title: 'SuiteScript 2.1 Debugger Notice' });
  const text = doc.createElement('span');
  text.textContent = 'SuiteScript 2.1 selected. "Execution Log" subtab is hidden (unsupported in native 2.1 debugger).';

  notice.append(icon, text);
  versionContainer.prepend(notice);
}

export function applyScriptDebuggerEnhancements(root: ParentNode = document): () => void {
  const doc = getOwnerDocument(root);

  // 1. Auto-select SuiteScript 2.1 if not already selected
  selectRuntimeVersion(root, '2.1');

  // 2. Synchronize Execution Log tab visibility with runtime version
  const syncState = () => {
    const version = getCurrentRuntimeVersion(root);
    const is21 = version === '2.1' || version === null; // default to 2.1 behavior
    setExecutionLogVisibility(root, !is21);
    ensureNoticeBanner(doc, is21);
  };

  syncState();

  // 3. Listen to version changes
  const versionInputs = Array.from(root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[name="runtimeversion"], select[name="runtimeversion"]'));
  const changeHandlers: Array<{ el: HTMLElement; handler: EventListener }> = [];

  for (const input of versionInputs) {
    const handler = () => syncState();
    input.addEventListener('change', handler);
    changeHandlers.push({ el: input, handler });
  }

  return () => {
    for (const { el, handler } of changeHandlers) {
      el.removeEventListener('change', handler);
    }
    setExecutionLogVisibility(root, true);
    ensureNoticeBanner(doc, false);
  };
}

let activeTeardown: (() => void) | undefined;

export function mountScriptDebuggerEnhancer(context: FeatureContext = { url: location.href }): void {
  if (!isScriptDebuggerPage(context.url)) return;

  const doc = context.uiAdapter?.contentDocument ?? document;
  activeTeardown?.();
  const teardown = applyScriptDebuggerEnhancements(doc);
  activeTeardown = teardown;

  context.scope?.add(() => {
    if (activeTeardown !== teardown) return;
    teardown();
    activeTeardown = undefined;
  });
}

const entry: FeatureEntry = {
  onEnable: mountScriptDebuggerEnhancer,
  onPageLoad: mountScriptDebuggerEnhancer,
  onDisable() {
    activeTeardown?.();
    activeTeardown = undefined;
  },
};

export default entry;
