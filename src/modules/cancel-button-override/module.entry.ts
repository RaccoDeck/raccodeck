import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { deferAfterNativeControlEvent, isNativeHandlerSlotVacant, resolveNativeControlPage, watchNativeControlPage, type NativeControlPage } from '../../core/netsuite/native-control-page';

export const CANCEL_SELECTOR = 'input#_cancel, input#secondary_cancel, button#_cancel, button#secondary_cancel, a#_cancel';
const RECORD_PATH = /^\/app\/(?:accounting\/transactions\/(?:salesord|invoice|custinvc|cashsale|estimate|purchord|vendbill|custcred|itemship|itemrcpt)|common\/entity\/(?:custjob|vendor|employee|contact)|accounting\/item\/item)\.nl$/;
const OWNED = '[data-nsp-injected], [data-nsp-shadow-surface]';

export function isRecordEditUrl(value: string): boolean {
  const url = resolveSameOriginNetSuiteHttpsUrl(value, value);
  return Boolean(url && RECORD_PATH.test(url.pathname) && url.searchParams.getAll('e').length === 1
    && url.searchParams.get('e') === 'T' && url.searchParams.getAll('id').length === 1
    && /^[1-9]\d*$/.test(url.searchParams.get('id') ?? ''));
}

export function getViewModeUrl(value: string): string | undefined {
  if (!isRecordEditUrl(value)) return undefined;
  const url = new URL(value);
  url.searchParams.delete('e'); url.searchParams.delete('whence');
  return url.href;
}

function recordForm(page: NativeControlPage): HTMLFormElement | undefined {
  if (!isRecordEditUrl(page.url)) return undefined;
  const forms = [...page.document.querySelectorAll<HTMLFormElement>('form#main_form, form[name="main_form"]')]
    .filter((form) => !form.closest(OWNED));
  if (forms.length !== 1 || !page.document.querySelector('.uir-page-title')) return undefined;
  const form = forms[0];
  const idFields = [...form.querySelectorAll<HTMLInputElement>('input[name="id"]')].filter((el) => !el.closest(OWNED));
  if (idFields.length !== 1 || idFields[0].type !== 'hidden' || idFields[0].value !== new URL(page.url).searchParams.get('id')) return undefined;
  const action = resolveSameOriginNetSuiteHttpsUrl(form.getAttribute('action'), page.url);
  if (!action || action.pathname !== new URL(page.url).pathname) return undefined;
  return form;
}

export function isCancelButton(target: EventTarget | null): boolean {
  const element = target && 'nodeType' in target && target.nodeType === 1 ? target as Element : undefined;
  return Boolean(element?.closest(CANCEL_SELECTOR));
}

/** Limit the override to a verified existing record's own native cancel control. */
function cancelControl(event: MouseEvent, page: NativeControlPage): HTMLElement | undefined {
  if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return undefined;
  const element = event.target && 'nodeType' in event.target && event.target.nodeType === 1 ? event.target as Element : undefined;
  const control = element?.closest<HTMLElement>(CANCEL_SELECTOR);
  const form = recordForm(page);
  if (!control || !form || control.closest(OWNED) || !form.contains(control)
    || control.hasAttribute('disabled') || control.getAttribute('aria-disabled') === 'true') return undefined;
  if (page.document.querySelectorAll('[id]').length && [...page.document.querySelectorAll('[id]')].filter((el) => el.id === control.id).length !== 1) return undefined;
  if (control.tagName !== 'A' && (control as HTMLButtonElement).type !== 'button') return undefined;
  // A native inline handler or anchor default is an identifiable behavior to
  // replace. Delegated/JET navigation without either is not a qualified target.
  if (!control.hasAttribute('onclick') && control.tagName !== 'A') return undefined;
  return control;
}

export function attachCancelButtonOverride(
  context: FeatureContext,
  navigate: (url: string, doc: Document) => void = (url, doc) => doc.defaultView?.location.assign(url),
): () => void {
  if (context.scope?.signal.aborted) return () => undefined;
  let stopped = false;
  let mountedDocument: Document | undefined;
  const pendingRestores = new Set<() => void>();
  const onClick = (event: MouseEvent) => {
    const page = resolveNativeControlPage(context);
    if (stopped || !page || page.document !== mountedDocument) return;
    const control = cancelControl(event, page);
    if (!control) return;
    const targetUrl = getViewModeUrl(page.url);
    if (!targetUrl) return;
    const original = control.getAttribute('onclick');
    let cancelScheduled: (() => void) | undefined;
    const restore = () => {
      cancelScheduled?.(); cancelScheduled = undefined;
      pendingRestores.delete(restore);
      if (original !== null && isNativeHandlerSlotVacant(control, 'onclick')) control.setAttribute('onclick', original);
    };
    // Temporarily suppress only this native inline handler, not other feature
    // listeners. Preserve exact text without parsing or executing it ourselves.
    if (original !== null) {
      control.removeAttribute('onclick'); pendingRestores.add(restore);
      cancelScheduled = deferAfterNativeControlEvent(page.document, restore);
    }
    event.preventDefault();
    navigate(targetUrl, page.document);
  };
  const removeWatch = watchNativeControlPage(context, 'cancel-button-override', (page) => {
    const nextDocument = page && recordForm(page) ? page.document : undefined;
    if (nextDocument !== mountedDocument) {
      mountedDocument?.removeEventListener('click', onClick, true);
      for (const restore of [...pendingRestores]) restore();
      mountedDocument = nextDocument;
      mountedDocument?.addEventListener('click', onClick, true);
    }
    context.reportState?.(nextDocument ? 'running' : 'blocked', nextDocument ? undefined : 'ui-unavailable');
  });
  const dispose = () => {
    if (stopped) return;
    stopped = true; removeWatch();
    mountedDocument?.removeEventListener('click', onClick, true); mountedDocument = undefined;
    for (const restore of [...pendingRestores]) restore();
    context.scope?.signal.removeEventListener('abort', dispose);
  };
  context.scope?.signal.addEventListener('abort', dispose, { once: true });
  context.scope?.add(dispose);
  return dispose;
}

let active: { context: FeatureContext; dispose: () => void } | undefined;
function start(context: FeatureContext): void {
  if (active?.context === context) return;
  active?.dispose();
  active = { context, dispose: attachCancelButtonOverride(context) };
}
const entry: FeatureEntry = { onEnable: start, onPageLoad: start, onDisable() { active?.dispose(); active = undefined; } };
export default entry;
