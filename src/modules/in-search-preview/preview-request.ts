import { isNetSuiteHostname } from '../../core/netsuite/hosts';

const SEARCH_EDITOR_PATH = '/app/common/search/search.nl';
const SEARCH_RESULTS_PATH = '/app/common/search/searchresults.nl';

/** Finds the actual NetSuite Preview control without relying on a legacy id. */
export function findSavedSearchNativePreviewControl(
  form?: HTMLFormElement,
  root: ParentNode = document,
): HTMLElement | null {
  const candidates = Array.from(root.querySelectorAll<HTMLElement>([
    '#submitter',
    'button[name="preview"]', 'input[name="preview"]',
    'button[value="Preview"]', 'input[value="Preview"]',
    '[data-action="preview"]',
    // Redwood buttons commonly expose Preview only as their accessible text.
    'button', 'input[type="button"]', 'input[type="submit"]',
  ].join(',')));
  return candidates.find((candidate) => {
    if (candidate.closest(`[data-nsp-saved-search-preview-control="1"]`)) return false;
    const owningForm = candidate.closest('form');
    if (form && owningForm !== form && candidate.getAttribute('form') !== form.id) return false;
    const text = `${candidate.getAttribute('name') ?? ''} ${candidate.getAttribute('value') ?? ''} ${candidate.textContent ?? ''}`.trim();
    return /\bpreview\b/i.test(text);
  }) ?? null;
}

function previewControlForm(control: HTMLElement, fallback: HTMLFormElement): HTMLFormElement {
  const nested = control.closest<HTMLFormElement>('form');
  if (nested) return nested;
  const formId = control.getAttribute('form');
  const associated = formId ? fallback.ownerDocument.getElementById(formId) : null;
  return associated instanceof HTMLFormElement ? associated : fallback;
}

/** Clears NetSuite's client-only duplicate-submit guard for an iframe Preview. */
function resetSavedSearchPreviewSubmissionGuard(form: HTMLFormElement): void {
  const ownerDocument = form.ownerDocument;
  const EventConstructor = ownerDocument.defaultView?.Event ?? Event;
  const marker = form.querySelector<HTMLInputElement>('input[type="hidden"]#submitted, input[type="hidden"][name="submitted"]')
    ?? ownerDocument.querySelector<HTMLInputElement>('input[type="hidden"]#submitted, input[type="hidden"][name="submitted"]');
  if (!marker) return;
  marker.value = 'F';
  marker.dispatchEvent(new EventConstructor('input', { bubbles: true }));
  marker.dispatchEvent(new EventConstructor('change', { bubbles: true }));
}

export function getSavedSearchPreviewUrl(urlLike: string, currentUrl = location.href): string | undefined {
  try {
    const requested = new URL(urlLike, currentUrl);
    const current = new URL(currentUrl);
    if (
      requested.protocol !== 'https:' ||
      !isNetSuiteHostname(requested.hostname) ||
      requested.origin !== current.origin ||
      requested.pathname.toLowerCase() !== SEARCH_EDITOR_PATH
    ) {
      return undefined;
    }
    const savedSearchId = requested.searchParams.get('id') || current.searchParams.get('id');
    if (savedSearchId && /^\d+$/.test(savedSearchId)) {
      requested.pathname = SEARCH_RESULTS_PATH;
      requested.searchParams.delete('id');
      requested.searchParams.delete('run');
      requested.searchParams.set('searchid', savedSearchId);
      return requested.toString();
    }
    requested.searchParams.set('run', 'T');
    return requested.toString();
  } catch {
    return undefined;
  }
}

/** Targets an owned iframe and delegates the current draft to NetSuite's native Preview control. */
export function submitSavedSearchPreviewForm(
  form: HTMLFormElement,
  frameName: string,
  currentUrl = location.href,
  nativePreview?: HTMLElement | null,
): boolean {
  if (!frameName || !nativePreview || !nativePreview.isConnected) return false;
  const targetForm = previewControlForm(nativePreview, form);
  // NetSuite UI variants may give the owning command form a non-editor action
  // even though the visible page is a Saved Search editor. Validate that page
  // context, then let the native Preview handler choose its own submission
  // route so it can serialize the current draft.
  if (!getSavedSearchPreviewUrl(currentUrl, currentUrl)) return false;

  const originalTarget = targetForm.getAttribute('target');
  targetForm.setAttribute('target', frameName);
  try {
    resetSavedSearchPreviewSubmissionGuard(targetForm);
    nativePreview.click();
    return true;
  } catch {
    return false;
  } finally {
    if (originalTarget === null) targetForm.removeAttribute('target');
    else targetForm.setAttribute('target', originalTarget);
  }
}
