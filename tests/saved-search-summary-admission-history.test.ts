// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSummaryPublicAdmissionHistory, createSummaryPublicCohortWitness } from '../src/core/write/saved-search-summary-public-witness';
import { captureSummaryPublicCohort } from '../src/core/write/saved-search-summary-public-cohort';
import { reserveOwnedAppearance } from '../src/core/ui-kit/owned-appearance-coordination';

let controller: AbortController;
beforeEach(() => {
  (window as any).happyDOM.setURL('https://123.app.netsuite.com/app/common/search/search.nl?cu=T&e=F');
  document.body.innerHTML = '<form id="returnfields_form"><table id="returnfields_splits"><tbody><tr id="returnfields_row_1" data-line-number="1" data-line-id="00000000-0000-4000-8000-000000000001"><td data-field-name="rffield">Name</td><td data-field-name="rfsummary"></td></tr></tbody></table></form>';
  controller = new AbortController();
});
afterEach(() => { controller.abort(); document.body.replaceChildren(); document.documentElement.removeAttribute('data-nsp-native-popup-document'); vi.restoreAllMocks(); });

it('observes before the single capture and refuses mutation/restoration inside its DOM reads', () => {
  const history = createSummaryPublicAdmissionHistory(document, { signal: controller.signal, isCurrent: () => true })!;
  let changed = false;
  const query = document.querySelectorAll.bind(document);
  vi.spyOn(document, 'querySelectorAll').mockImplementation(((selector: string) => {
    if (!changed) { changed = true; const row = document.getElementById('returnfields_row_1')!; row.setAttribute('class', 'changed'); row.removeAttribute('class'); }
    return query(selector);
  }) as typeof document.querySelectorAll);
  const original = captureSummaryPublicCohort(document)!;
  expect(original).toBeDefined(); expect(history.bind(original)).toBe(false); expect(history.isCurrent()).toBe(false); history.dispose();
});

it('binds only once, has no operation authority and attributes one closed marker set/remove on the exact root', () => {
  const history = createSummaryPublicAdmissionHistory(document, { signal: controller.signal, isCurrent: () => true })!;
  const original = captureSummaryPublicCohort(document)!; expect(history.bind(original)).toBe(true);
  expect('bindOperation' in history).toBe(false); expect('marker' in history).toBe(false); expect('mutate' in history).toBe(false);
  const marker = history.createDocumentMarker()!;
  expect(marker.set()).toBe(true); expect(document.documentElement.getAttribute('data-nsp-native-popup-document')).toBe(marker.token);
  expect(history.isCurrent()).toBe(true); expect(marker.remove()).toBe(true); expect(history.isCurrent()).toBe(true);
  expect(history.createDocumentMarker()).toBeUndefined(); expect(history.bind(original)).toBe(false); history.dispose();
});

it.each(['pending', 'delivered'] as const)('does not lose %s unrelated records before a technical operation', async mode => {
  const history = createSummaryPublicAdmissionHistory(document, { signal: controller.signal, isCurrent: () => true })!;
  expect(history.bind(captureSummaryPublicCohort(document)!)).toBe(true);
  const marker = history.createDocumentMarker()!;
  const row = document.getElementById('returnfields_row_1')!; row.setAttribute('class', 'changed'); row.removeAttribute('class');
  if (mode === 'delivered') await new Promise(resolve => setTimeout(resolve, 0));
  expect(marker.set()).toBe(false); expect(history.isCurrent()).toBe(false); history.dispose();
});

it('uses retained intrinsics rather than an opaque root method and never removes foreign ownership', () => {
  const history = createSummaryPublicAdmissionHistory(document, { signal: controller.signal, isCurrent: () => true })!;
  expect(history.bind(captureSummaryPublicCohort(document)!)).toBe(true);
  const marker = history.createDocumentMarker()!;
  const opaque = vi.spyOn(document.documentElement, 'setAttribute').mockImplementation(() => { throw Error('opaque setter'); });
  expect(marker.set()).toBe(true); expect(opaque).not.toHaveBeenCalled(); opaque.mockRestore();
  document.documentElement.setAttribute('data-nsp-native-popup-document', 'foreign');
  expect(marker.remove()).toBe(false); expect(document.documentElement.getAttribute('data-nsp-native-popup-document')).toBe('foreign'); history.dispose();
});

it('revokes on abort and leaves old marker capabilities unable to start a new write', () => {
  const history = createSummaryPublicAdmissionHistory(document, { signal: controller.signal, isCurrent: () => true })!;
  expect(history.bind(captureSummaryPublicCohort(document)!)).toBe(true);
  const marker = history.createDocumentMarker()!; controller.abort(); expect(marker.set()).toBe(false); history.dispose();
});

it('cleans only the original owned marker after root replacement without reviving history', () => {
  const root = document.documentElement;
  const history = createSummaryPublicAdmissionHistory(document, { signal: controller.signal, isCurrent: () => true })!;
  expect(history.bind(captureSummaryPublicCohort(document)!)).toBe(true);
  const marker = history.createDocumentMarker()!; expect(marker.set()).toBe(true);
  const next = document.createElement('html'); next.innerHTML = '<head></head><body></body>'; next.setAttribute('data-nsp-native-popup-document', 'foreign');
  try {
    // happy-dom rejects replaceWith while the old Document element still exists.
    root.remove(); document.append(next);
    expect(history.isCurrent()).toBe(false); expect(marker.remove()).toBe(true);
    expect(root.hasAttribute('data-nsp-native-popup-document')).toBe(false); expect(next.getAttribute('data-nsp-native-popup-document')).toBe('foreign');
  } finally { next.remove(); if (!root.isConnected) document.append(root); history.dispose(); }
});

it('refuses a reentrant history check rather than certifying a technical operation', () => {
  let probe = false;
  const history = createSummaryPublicAdmissionHistory(document, { signal: controller.signal, isCurrent: () => { if (probe) history!.isCurrent(); return true; } })!;
  expect(history.bind(captureSummaryPublicCohort(document)!)).toBe(true);
  const marker = history.createDocumentMarker()!; probe = true;
  expect(marker.set()).toBe(false); expect(history.isCurrent()).toBe(false);
  expect(document.documentElement.hasAttribute('data-nsp-native-popup-document')).toBe(false); history.dispose();
});

it('overlaps observation through creation of the actual operation witness on the original cohort', () => {
  const reserved = reserveOwnedAppearance(document, controller.signal); if (!reserved.ok) throw Error('reservation');
  const history = createSummaryPublicAdmissionHistory(document, { signal: controller.signal, isCurrent: () => true })!;
  const original = captureSummaryPublicCohort(document)!; expect(history.bind(original)).toBe(true);
  const acquired = reserved.reservation.acquire(); if (!acquired.ok) throw Error('acquisition');
  const witness = createSummaryPublicCohortWitness(original, { markerId: 'nsp-summary-public-row-admission-overlap', signal: controller.signal,
    isCurrent: () => acquired.lease.isCurrent(), admissionHistory: history })!;
  try {
    expect(witness).toBeDefined(); expect(history.isCurrent()).toBe(true); expect(witness.isCurrent()).toBe(true);
    expect(reserved.reservation.takeLease()).toBe(acquired.lease); history.dispose();
    expect(witness.isCurrent()).toBe(true);
  } finally { witness?.dispose(); history.dispose(); reserved.reservation.release(); acquired.lease.release(); }
});

it('does not exempt a lookalike operation marker or a restored native attribute during handoff', () => {
  const history = createSummaryPublicAdmissionHistory(document, { signal: controller.signal, isCurrent: () => true })!;
  expect(history.bind(captureSummaryPublicCohort(document)!)).toBe(true);
  const fake = document.createElement('span'); fake.id = 'nsp-summary-public-row-lookalike'; fake.dataset.nspInjected = '1';
  document.querySelector('form')!.append(fake);
  expect(history.isCurrent()).toBe(false); history.dispose();
});
