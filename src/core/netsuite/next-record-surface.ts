import type { NetSuitePageContext } from '../../platform/netsuite/page-context';
import { detectNetSuiteBusinessRoute } from './detector';
import { isKnownRecordEditRoute } from './record-action-route';
import { resolveSameOriginNetSuiteHttpsUrl } from './hosts';

/** Shared by the native and hybrid profiles; never inherit spacing into owned UI. */
export const NEXT_DENSITY_EXCLUDED = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-overlay-portal], [id^="nsp-"], header, nav, [role="dialog"], [role="menu"], oj-popup, oj-dialog';
const MAX_FIELDS = 512;
const MAX_TRANSPORT_FRAMES = 8;
const CONTENT_PATHS: Readonly<Record<string, string>> = {
  'sales-order': '/app/accounting/transactions/salesord.nl',
  customer: '/app/common/entity/custjob.nl',
  // The generic Next entity route is admitted only for this customer document.
  entity: '/app/common/entity/custjob.nl',
};
const EDITABLE = 'input:not([type="hidden"]), select, textarea, [contenteditable]:not([contenteditable="false"])';

function isVisible(element: HTMLElement, hidden = new Map<HTMLElement, boolean>()): boolean {
  for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
    if (!hidden.has(ancestor)) {
      const style = ancestor.ownerDocument.defaultView!.getComputedStyle(ancestor);
      hidden.set(ancestor, ancestor.hidden || ancestor.getAttribute('aria-hidden') === 'true'
        || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse');
    }
    if (hidden.get(ancestor)) return false;
  }
  return true;
}

/** Native Classic transport placeholders are not embedded record surfaces.
 * Inspect only the host elements; never enter, navigate or execute their documents. */
function hasOnlyHiddenNativeTransports(doc: Document): boolean {
  const frames = doc.querySelectorAll<HTMLIFrameElement>('iframe, frame');
  if (frames.length > MAX_TRANSPORT_FRAMES) return false;
  for (const frame of frames) {
    const id = frame.getAttribute('id');
    if (frame.localName !== 'iframe' || !id || !/^server_commands(?:_[1-9]\d{0,2})?$/.test(id)
      || frame.getAttribute('name') !== id || frame.getAttribute('src') !== 'javascript:false'
      || frame.hasAttribute('srcdoc') || frame.closest(`${NEXT_DENSITY_EXCLUDED}, .uir-field-wrapper`)
      || isVisible(frame)) return false;
    const bounds = frame.getBoundingClientRect();
    if (bounds.width !== 0 || bounds.height !== 0) return false;
  }
  return true;
}

/** Customer views expose one native navigation button as a submit control.
 * Recognize its DOM contract without invoking it or relaxing save/edit guards. */
function hasUnexpectedSubmitControls(form: HTMLFormElement, contentPath: string): boolean {
  if (form.querySelector('#submitter, #secondarysubmitter')) return true;
  const controls = form.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button[type="submit"], input[type="submit"]');
  if (!controls.length) return false;
  const button = controls[0];
  if (contentPath !== CONTENT_PATHS.customer || controls.length !== 1
    || !button.matches('button#viewalltransactions.uir-button[name="viewalltransactions"]')
    || button.form !== form || button.closest('form') !== form
    || button.hasAttribute('formaction') || button.hasAttribute('formmethod')
    || Boolean(button.closest(`${NEXT_DENSITY_EXCLUDED}, .uir-field-wrapper`))
    || form.ownerDocument.querySelectorAll('[id="viewalltransactions"]').length !== 1) return true;
  // Missing/invalid button types default to submit. This exception must not
  // conceal another submit control that lacks an explicit type attribute.
  return Array.from(form.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input[type="image"]'))
    .some(control => control !== button && (control.type === 'submit' || control.type === 'image'));
}

export interface NextRecordSurface {
  document: Document;
  frame: HTMLIFrameElement;
  fields: HTMLElement[];
}

/** Qualified view profile only. The redwood-next theme alone never grants admission. */
export function resolveNextRecordSurface(page: NetSuitePageContext, hostUrl: URL): NextRecordSurface | undefined {
  const host = page.hostDocument;
  if (page.shellMode !== 'next' || !['embedded-classic', 'mixed'].includes(page.contentKind)
    || page.contentAvailability !== 'ready' || page.transport.relationship !== 'embedded-same-origin'
    || page.route.pageType !== 'record' || page.route.variant !== 'record-view') return undefined;
  const frames = host.querySelectorAll<HTMLIFrameElement>('iframe#classicIframe');
  if (frames.length !== 1) return undefined;
  const frame = frames[0];
  if (!frame.isConnected || frame.closest(NEXT_DENSITY_EXCLUDED)) return undefined;
  try {
    if (!isVisible(frame)) return undefined;
    const doc = frame.contentDocument;
    if (!doc || doc !== page.targetDocument || doc !== page.contentDocument
      || doc === host || doc.defaultView?.document !== doc || !hasOnlyHiddenNativeTransports(doc)) return undefined;
    const contentUrl = resolveSameOriginNetSuiteHttpsUrl(doc.location.href, hostUrl.href);
    const source = frame.getAttribute('src');
    const sourceUrl = source ? resolveSameOriginNetSuiteHttpsUrl(source, hostUrl.href) : undefined;
    const hostRoute = detectNetSuiteBusinessRoute(hostUrl.href);
    const contentRoute = contentUrl && detectNetSuiteBusinessRoute(contentUrl.href);
    const expectedPath = CONTENT_PATHS[hostRoute.recordType ?? ''];
    const viewRoute = /^\/next\/(sales-order|customer|entity)\/([1-9]\d{0,19})\/?$/;
    if (!viewRoute.test(hostUrl.pathname) || !expectedPath || !contentUrl || !sourceUrl
      || contentUrl.pathname !== expectedPath || sourceUrl.pathname !== expectedPath
      || !contentRoute || hostRoute.recordId !== contentRoute.recordId
      || contentUrl.searchParams.getAll('id').length !== 1
      || sourceUrl.searchParams.getAll('id').length !== 1
      || sourceUrl.searchParams.get('id') !== hostRoute.recordId
      || [hostUrl, contentUrl, sourceUrl].some(url => isKnownRecordEditRoute(url.href)
        || ['e', 'edit'].some(key => url.searchParams.getAll(key).length > 1
          || (url.searchParams.has(key) && url.searchParams.get(key)?.toLowerCase() !== 'f')))) return undefined;
    if (doc.body?.getAttribute('data-page-theme') !== 'redwood-next'
      || doc.querySelector('oj-form-layout, oj-table, oj-c-form-layout, oj-c-table')
      || doc.querySelectorAll('form#main_form').length !== 1) return undefined;
    const form = doc.querySelector<HTMLFormElement>('form#main_form')!;
    if (form.closest(NEXT_DENSITY_EXCLUDED) || hasUnexpectedSubmitControls(form, expectedPath)) return undefined;
    const candidates = form.querySelectorAll<HTMLElement>('.uir-field-wrapper');
    if (candidates.length > MAX_FIELDS) return undefined;
    const fields: HTMLElement[] = [];
    const hidden = new Map<HTMLElement, boolean>();
    for (const field of candidates) {
      if (field.localName !== 'div' || field.closest('form') !== form
        || field.closest(NEXT_DENSITY_EXCLUDED) || field.querySelector(NEXT_DENSITY_EXCLUDED)
        || field.querySelector(EDITABLE) || field.querySelector('.uir-field-wrapper')) continue;
      const [label, value, assistance] = Array.from(field.children);
      if (field.children.length !== 3 || !label.matches('span.uir-label[id$="_fs_lbl_uir_label"]')
        || !value.matches('span.uir-field.inputreadonly')
        || !assistance.matches('div.uir-field-assistive-row')
        || !assistance.querySelector('.uir-assistive-content') || !assistance.querySelector('.uir-required')) continue;
      if (isVisible(field, hidden)) fields.push(field);
    }
    return fields.length ? { document: doc, frame, fields } : undefined;
  } catch { return undefined; }
}
