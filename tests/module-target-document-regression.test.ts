// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyWindow } from 'happy-dom';
import { LifecycleScope } from '../src/platform/contracts';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import formulaDebugger from '../src/modules/saved-search-formula-debugger/module.entry';
import matchHelper from '../src/modules/three-way-match-helper/module.entry';
import shortageRadar from '../src/modules/work-order-shortage-radar/module.entry';
import draftGuardian, { getDraftIdentity } from '../src/modules/desktop-draft-guardian/module.entry';
import { computeScopedDraftKey, getDraftFromStorage, saveDraftToStorage } from '../src/modules/desktop-draft-guardian/draft-storage';

const scopes: LifecycleScope[] = [];
const rootUrl = 'https://test123.app.netsuite.com/app/center/card.nl';
const rowFixture = `
  <h1 class="uir-page-title">Fixture</h1>
  <table id="item_splits"><tbody><tr id="item_row_1" class="uir-machine-row">
    <td data-ns-field="item">Synthetic item</td>
    <td data-ns-field="quantity">2</td>
    <td data-ns-field="rate">5</td>
    <td data-ns-field="orderquantity">2</td>
    <td data-ns-field="porate">5</td>
    <td data-ns-field="quantityreceived">2</td>
    <td data-ns-field="quantityavailable">0</td>
  </tr></tbody></table>`;

function embeddedPage(path: string, html: string) {
  document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><h1>Shell</h1><iframe id="classicIframe"></iframe></body>';
  const frame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
  const targetDocument = frame.contentDocument!;
  // Fixture URL only: native navigation is disabled in Vitest configuration.
  Object.defineProperty(targetDocument, 'location', {
    configurable: true,
    value: new URL(path, rootUrl),
  });
  targetDocument.body.className = 'uir-classic';
  targetDocument.body.innerHTML = html;
  const uiAdapter = resolveNetSuiteUiAdapter(document);
  expect(uiAdapter.contentDocument).toBe(targetDocument);
  expect(uiAdapter.supports('content-document')).toBe(true);
  const scope = new LifecycleScope();
  scopes.push(scope);
  return { targetDocument, context: { url: rootUrl, scope, uiAdapter }, scope };
}

afterEach(async () => {
  for (const scope of scopes.splice(0)) await scope.dispose();
  vi.useRealTimers();
  document.documentElement.innerHTML = '<head></head><body></body>';
});

describe('draft guardian simultaneous content-document mounts', () => {
  function recordDocuments(ids: readonly ['12' | '13', '12' | '13']) {
    (window as unknown as HappyWindow).happyDOM.setURL(rootUrl);
    document.body.innerHTML = '<h1>Authored record shells</h1><iframe id="record-A"></iframe><iframe id="record-B"></iframe>';
    return ids.map((recordId, index) => {
      const frame = document.querySelector<HTMLIFrameElement>(index === 0 ? '#record-A' : '#record-B')!;
      const doc = frame.contentDocument!;
      // Established fixture URL seam: happy-dom child navigation is blocked.
      // Adapter, owning Window, native Storage and mounted listeners are unmocked.
      Object.defineProperty(doc, 'location', { configurable: true, value: new URL(`/app/crm/support/case.nl?id=${recordId}`, rootUrl) });
      doc.body.className = 'uir-classic';
      doc.body.innerHTML = '<span data-role-name="Role A"></span><form><textarea id="memo" name="memo">Server text</textarea></form>';
      const uiAdapter = resolveNetSuiteUiAdapter(doc);
      expect(uiAdapter.contentDocument).toBe(doc);
      expect(uiAdapter.supports('content-document')).toBe(true);
      const field = doc.querySelector<HTMLTextAreaElement>('#memo')!;
      const identity = getDraftIdentity(doc, field);
      expect(identity).toMatchObject({ account: 'TEST123', role: 'Role A', recordType: 'case', recordId, fieldId: 'memo' });
      expect(identity.instance).toBeUndefined();
      const key = computeScopedDraftKey(identity);
      const storage = doc.defaultView!.sessionStorage;
      const mount = async () => {
        const scope = new LifecycleScope();
        scopes.push(scope);
        await draftGuardian.onPageLoad?.({ url: doc.location.href, scope, uiAdapter });
        return scope;
      };
      const input = (value: string) => {
        field.value = value;
        field.dispatchEvent(new doc.defaultView!.Event('input', { bubbles: true }));
      };
      return { recordId, doc, field, identity, key, storage, mount, input };
    });
  }

  it.each([
    ['12', '13'], ['13', '12'],
  ] as const)('captures distinct attributed cases %s/%s through their own mounted input listeners', async (firstId, secondId) => {
    const [first, second] = recordDocuments([firstId, secondId]);
    await first.mount();
    await second.mount();
    first.input(' x ');
    second.input('Different exact text');
    expect(first.key).not.toBe(second.key);
    expect(getDraftFromStorage(first.storage, first.key)).toMatchObject({ value: ' x ', identity: first.identity, recordId: firstId });
    expect(getDraftFromStorage(second.storage, second.key)).toMatchObject({ value: 'Different exact text', identity: second.identity, recordId: secondId });
    second.input('');
    expect(getDraftFromStorage(first.storage, first.key)?.value).toBe(' x ');
    expect(getDraftFromStorage(second.storage, second.key)?.value).toBe('');
    expect(document.querySelector('.nsp-draft-guardian-banner')).toBeNull();
  });

  it('disposes mount A without removing B recovery or its capture listener and retains both drafts', async () => {
    const [first, second] = recordDocuments(['12', '13']);
    const initialA = await first.mount(), initialB = await second.mount();
    first.input('Draft A');
    second.input('Draft B');
    await initialA.dispose();
    await initialB.dispose();
    first.field.value = 'Server text';
    second.field.value = 'Server text';
    const scopeA = await first.mount();
    await second.mount();
    const bannerB = second.doc.querySelector<HTMLElement>('.nsp-draft-guardian-banner')!;
    expect(first.doc.querySelector('.nsp-draft-guardian-banner')).not.toBeNull();
    expect(bannerB).not.toBeNull();
    const rawA = first.storage.getItem(first.key), rawB = second.storage.getItem(second.key);
    await scopeA.dispose();
    expect(first.doc.querySelector('.nsp-draft-guardian-banner')).toBeNull();
    expect(bannerB.isConnected).toBe(true);
    expect(first.storage.getItem(first.key)).toBe(rawA);
    expect(second.storage.getItem(second.key)).toBe(rawB);
    first.input('Edit after A disabled');
    expect(first.storage.getItem(first.key)).toBe(rawA);
    second.input('B remains active');
    expect(getDraftFromStorage(second.storage, second.key)?.value).toBe('B remains active');
    expect(first.storage.getItem(first.key)).toBe(rawA);
  });
});

describe('module content-document contract', () => {
  it('mounts and disposes Formula Debugger only in the adapter content document', async () => {
    const { targetDocument, context, scope } = embeddedPage('/app/common/search/search.nl', '<textarea id="formula">NVL({amount}, 0)</textarea>');
    await formulaDebugger.onPageLoad?.(context);
    const button = targetDocument.getElementById('nsp-formula-debugger-btn')!;
    expect(button).not.toBeNull();
    expect(document.getElementById('nsp-formula-debugger-btn')).toBeNull();
    button.click();
    expect(targetDocument.getElementById('nsp-formula-debugger-modal')).not.toBeNull();
    targetDocument.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(targetDocument.getElementById('nsp-formula-debugger-modal')).toBeNull();
    await scope.dispose();
    expect(targetDocument.getElementById('nsp-formula-debugger-btn')).toBeNull();
  });

  it.each([
    ['/app/accounting/transactions/vendbill.nl', matchHelper, 'nsp-3way-match-badge'],
    ['/app/accounting/transactions/workord.nl', shortageRadar, 'nsp-wo-shortage-radar-badge'],
  ] as const)('runs %s against its content document and owns its cleanup', async (path, entry, badgeId) => {
    vi.useFakeTimers();
    const { targetDocument, context, scope } = embeddedPage(path, rowFixture);
    await entry.onPageLoad?.(context);
    await vi.advanceTimersByTimeAsync(400);
    expect(targetDocument.getElementById(badgeId)).not.toBeNull();
    expect(document.getElementById(badgeId)).toBeNull();
    await scope.dispose();
    expect(targetDocument.getElementById(badgeId)).toBeNull();
  });

  it('cancels the delayed embedded scan when its lifecycle is disposed', async () => {
    vi.useFakeTimers();
    const { targetDocument, context, scope } = embeddedPage('/app/accounting/transactions/workord.nl', rowFixture);
    await shortageRadar.onPageLoad?.(context);
    await scope.dispose();
    await vi.advanceTimersByTimeAsync(400);
    expect(targetDocument.querySelector('[role="status"]')).toBeNull();
  });

  it('reads recovery from the content window storage and cleans its banner there', async () => {
    const { targetDocument, context, scope } = embeddedPage('/app/crm/support/case.nl?id=42', '<span data-role-name="Synthetic Role"></span><div><textarea name="memo"></textarea></div>');
    const storage = targetDocument.defaultView!.sessionStorage;
    const identity = getDraftIdentity(targetDocument, targetDocument.querySelector<HTMLTextAreaElement>('textarea')!);
    expect(identity.instance).toBeUndefined();
    const key = computeScopedDraftKey(identity);
    saveDraftToStorage(storage, {
      key, fieldId: 'memo', value: 'Synthetic recovery text', timestamp: Date.now(), url: targetDocument.location.href, identity,
    });
    await draftGuardian.onPageLoad?.(context);
    expect(targetDocument.querySelector('.nsp-draft-guardian-banner')).not.toBeNull();
    expect(document.querySelector('.nsp-draft-guardian-banner')).toBeNull();
    await scope.dispose();
    expect(targetDocument.querySelector('.nsp-draft-guardian-banner')).toBeNull();
  });

  it('reports a refused native sessionStorage getter only in the actual content document and owns its cleanup', async () => {
    const { targetDocument, context, scope } = embeddedPage('/app/crm/support/case.nl?id=42', '<span data-role-name="Synthetic Role"></span><textarea name="memo">Retained fixture text</textarea>');
    const deniedStorage = vi.spyOn(targetDocument.defaultView!, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('Fixture access refused', 'SecurityError');
    });
    try {
      await draftGuardian.onPageLoad?.(context);
      expect(deniedStorage).toHaveBeenCalledOnce();
      const notice = targetDocument.querySelector<HTMLElement>('.nsp-draft-guardian-banner')!;
      expect(notice).not.toBeNull();
      expect(notice.getAttribute('role')).toBe('status');
      expect(notice.getAttribute('aria-live')).toBe('polite');
      expect(notice.getAttribute('aria-atomic')).toBe('true');
      expect(notice.textContent).toContain('not been backed up');
      expect(document.querySelector('.nsp-draft-guardian-banner')).toBeNull();
      expect(targetDocument.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('Retained fixture text');
      await scope.dispose();
      expect(targetDocument.querySelector('.nsp-draft-guardian-banner')).toBeNull();
    } finally { deniedStorage.mockRestore(); }
  });
});
