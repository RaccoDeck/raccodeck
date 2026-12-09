// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics } from '../src/core/observer/observer-bus';
import { runAuditedSavedSearchDraft, savedSearchDraftOutcomeMessage } from '../src/core/write/saved-search-draft';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import fieldOptionInspectorEntry, {
  FIELD_OPTION_PER_FIELD_LIMIT,
  FIELD_OPTION_VALUE_LENGTH_LIMIT,
  inspectFieldOptions,
  collectSavedSearchFieldCatalog,
  buildSavedSearchRelatedFieldsUrl,
  mountSavedSearchFieldFinderLauncher,
  mutationMayAffectSavedSearchFieldFinder,
  parseSavedSearchRelatedFieldOptions,
  renderFieldOptionInspectorPanel,
  serializeFieldOptionsToMarkdown,
} from '../src/modules/field-option-inspector/module.entry';
import { fieldOptionInspectorManifest } from '../src/modules/field-option-inspector/module.manifest';
import sublistNumbersEntry from '../src/modules/sublist-line-numbers/module.entry';
import draftEditorEntry from '../src/modules/saved-search-draft-editor/module.entry';
import { getSavedSearchDraftRuntimeSignal } from '../src/core/write/saved-search-draft-authorization';
import { disposeLocaleRuntime, setTestLocale } from '../src/ui/i18n';

// The real facade is tested separately; these tests verify UI routing and outcomes.
vi.mock('../src/core/write/saved-search-draft', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/core/write/saved-search-draft')>(),
  runAuditedSavedSearchDraft: vi.fn(),
}));

function finderHost(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]');
}

function finderRoot(): ShadowRoot | null {
  return finderHost()?.shadowRoot ?? null;
}

function finderQuery<T extends Element = HTMLElement>(selector: string): T | null {
  return finderRoot()?.querySelector<T>(selector) ?? null;
}

function finderRows(): HTMLElement[] {
  return Array.from(finderRoot()?.querySelectorAll<HTMLElement>('.nsp-field-finder-row') ?? []);
}

describe('field option inspector', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42');
    vi.mocked(runAuditedSavedSearchDraft).mockResolvedValue({ outcome: 'blocked', affectedCount: 0, auditPending: false });
  });
  afterEach(async () => {
    await fieldOptionInspectorEntry.onDisable?.({ url: location.href });
    document.documentElement.innerHTML = '';
    delete (window as unknown as { dropdowns?: unknown }).dropdowns;
    vi.mocked(runAuditedSavedSearchDraft).mockReset();
    vi.unstubAllGlobals();
  });

  describe('current Finder notification', () => {
    const applied = { outcome: 'applied', affectedCount: 1, auditPending: false } as const;
    function mountNotificationFixture(): { launcher: HTMLButtonElement; select: HTMLSelectElement } {
      document.body.innerHTML = `
        <aside id="other-feature-toast" role="status">Other feature status</aside>
        <form><textarea id="authored">Owner-authored text</textarea>
          <button id="native-save" type="button">Save</button>
          <div class="uir-field-wrapper"><input id="criteria_filter" name="criteria_filter" type="text" placeholder="Filter by Name or ID">
            <select id="criteriafield" name="field"><option value="">Choose</option>
              <option value="internalid">Internal ID</option><option value="entityid">Name</option>
              <option value="email">Email</option><option value="isinactive">Inactive</option>
              <option value="createddate">Date Created</option><option value="lastmodifieddate">Last Modified</option>
              <option value="custbody_region">Region</option><option value="salesrep">Sales Rep</option>
            </select>
          </div>
        </form>`;
      Object.defineProperty(document.getElementById('criteria_filter'), 'offsetParent', { value: document.body });
      mountSavedSearchFieldFinderLauncher({ url: location.href });
      return {
        launcher: document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher')!,
        select: document.getElementById('criteriafield') as HTMLSelectElement,
      };
    }
    function choose(gesture: 'pointer' | 'keyboard'): void {
      if (gesture === 'pointer') finderRows()[0].click();
      else finderQuery<HTMLInputElement>('.nsp-field-finder-query')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    }
    async function firstSuccess(launcher: HTMLButtonElement): Promise<HTMLElement> {
      vi.mocked(runAuditedSavedSearchDraft).mockResolvedValueOnce(applied);
      launcher.click();
      choose('pointer');
      await vi.waitFor(() => expect(document.getElementById('nsp-field-finder-toast')?.textContent)
        .toBe(savedSearchDraftOutcomeMessage(applied)));
      return document.getElementById('nsp-field-finder-toast')!;
    }

    const prerequisiteHelp = {
      en: 'Draft changes require Saved Search Draft Editing and a supported editable search.',
      fr: 'Les modifications du brouillon nécessitent l’édition des brouillons de recherches sauvegardées et une recherche modifiable prise en charge.',
    } as const;
    it.each((['en', 'fr'] as const).flatMap(language => (['active', 'absent', 'retired'] as const)
      .map(grant => ({ language, grant }))))('keeps initial prerequisite help truthful with $grant runtime grant ($language)', async ({ language, grant }) => {
      const writerScope = new LifecycleScope();
      try {
        setTestLocale(language);
        const { launcher, select } = mountNotificationFixture();
        if (grant !== 'absent') await draftEditorEntry.onEnable?.({ url: location.href, scope: writerScope });
        if (grant === 'retired') await writerScope.dispose();
        expect(Boolean(getSavedSearchDraftRuntimeSignal(location.href))).toBe(grant === 'active');
        const nativeFilter = document.getElementById('criteria_filter') as HTMLInputElement;
        nativeFilter.value = 'Native filter text';
        const authored = document.getElementById('authored') as HTMLTextAreaElement;
        authored.value = 'Edited owner-authored text';
        const peer = document.getElementById('other-feature-toast');
        const nativeChange = vi.fn(); select.addEventListener('change', nativeChange);
        launcher.click();
        const footer = finderQuery('.nsp-field-finder-status')!;
        if (grant === 'active') expect(footer.textContent, 'a current real dependency grant must not receive an enable instruction').not.toMatch(/\benable\b|\bactivez\b/i);
        expect(footer.textContent).toBe(prerequisiteHelp[language]);
        expect(footer.textContent).not.toMatch(/\bready\b|\bprêt(?:e)?\b/i);
        const query = finderQuery<HTMLInputElement>('.nsp-field-finder-query')!;
        query.value = 'ID'; query.dispatchEvent(new Event('input'));
        finderQuery<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click(); launcher.click();
        expect(finderQuery('.nsp-field-finder-status')).toBe(footer);
        expect(footer.textContent).toBe(prerequisiteHelp[language]);
        expect(finderQuery('.nsp-field-finder-query')).toBe(query); expect(query.value).toBe('ID');
        expect(document.getElementById('criteria_filter')).toBe(nativeFilter); expect(nativeFilter.value).toBe('Native filter text');
        expect(document.getElementById('authored')).toBe(authored); expect(authored.value).toBe('Edited owner-authored text');
        expect(document.getElementById('other-feature-toast')).toBe(peer); expect(peer?.textContent).toBe('Other feature status');
        expect(select.value).toBe(''); expect(nativeChange).not.toHaveBeenCalled();
        expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
      } finally { await writerScope.dispose(); disposeLocaleRuntime(); }
    });

    it.each([
      { outcome: 'blocked', affectedCount: 0, auditPending: false },
      { outcome: 'partial', affectedCount: 1, auditPending: false },
      { outcome: 'unknown', affectedCount: 0, auditPending: false },
      { outcome: 'delegated', affectedCount: 0, auditPending: false },
      { outcome: 'applied', affectedCount: 1, auditPending: true },
      { outcome: 'delegated', affectedCount: 0, auditPending: true },
    ] as const)('preserves $outcome operation status through filtering and reopen (auditPending=$auditPending)', async result => {
      const { launcher, select } = mountNotificationFixture();
      vi.mocked(runAuditedSavedSearchDraft).mockResolvedValueOnce(result);
      launcher.click(); choose('pointer');
      const expected = savedSearchDraftOutcomeMessage(result);
      await vi.waitFor(() => expect(finderQuery('.nsp-field-finder-status')?.textContent).toBe(expected));
      if (finderHost()!.hidden) launcher.click();
      const query = finderQuery<HTMLInputElement>('.nsp-field-finder-query')!;
      query.value = 'ID'; query.dispatchEvent(new Event('input'));
      expect(finderQuery('.nsp-field-finder-status')?.textContent).toBe(expected);
      finderQuery<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click(); launcher.click();
      expect(finderQuery('.nsp-field-finder-status')?.textContent).toBe(expected);
      expect(runAuditedSavedSearchDraft).toHaveBeenCalledTimes(1);
      expect(select.value).toBe('');
      expect((document.getElementById('authored') as HTMLTextAreaElement).value).toBe('Owner-authored text');
      expect(document.getElementById('other-feature-toast')?.textContent).toBe('Other feature status');
    });

    const unconfirmed = [
      { outcome: 'unknown', affectedCount: 0, auditPending: false },
      { outcome: 'blocked', affectedCount: 0, auditPending: false },
      { outcome: 'partial', affectedCount: 1, auditPending: false },
      { outcome: 'applied', affectedCount: 1, auditPending: true },
      { outcome: 'delegated', affectedCount: 0, auditPending: true },
    ] as const;
    for (const gesture of ['pointer', 'keyboard'] as const) {
      it.each(unconfirmed)(`retires previous Finder notification before pending ${gesture} outcome $outcome (auditPending=$auditPending)`, async (result) => {
        const { launcher, select } = mountNotificationFixture();
        const nativeChange = vi.fn(); select.addEventListener('change', nativeChange);
        const previous = await firstSuccess(launcher);
        let finish!: (value: Awaited<ReturnType<typeof runAuditedSavedSearchDraft>>) => void;
        vi.mocked(runAuditedSavedSearchDraft).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
        launcher.click();
        choose(gesture);
        try {
          expect(runAuditedSavedSearchDraft).toHaveBeenCalledTimes(2);
          expect(previous.isConnected).toBe(false);
          expect(document.getElementById('nsp-field-finder-toast')).toBeNull();
        } finally { finish(result); }
        await vi.waitFor(() => expect(finderQuery('.nsp-field-finder-status')?.textContent)
          .toBe(savedSearchDraftOutcomeMessage(result)));
        expect(document.getElementById('nsp-field-finder-toast')).toBeNull();
        expect(finderHost()?.hidden).toBe(false);
        expect(select.value).toBe(''); expect(nativeChange).not.toHaveBeenCalled();
        expect((document.getElementById('authored') as HTMLTextAreaElement).value).toBe('Owner-authored text');
        expect(document.getElementById('native-save')?.textContent).toBe('Save');
        expect(document.getElementById('other-feature-toast')?.textContent).toBe('Other feature status');
      });
    }

    it('serializes repeated busy gestures without retiring a newer unrelated notification', async () => {
      const { launcher } = mountNotificationFixture();
      await firstSuccess(launcher);
      let finish!: (value: Awaited<ReturnType<typeof runAuditedSavedSearchDraft>>) => void;
      vi.mocked(runAuditedSavedSearchDraft).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
      launcher.click(); choose('pointer');
      launcher.click(); // Reopen while the native operation is still pending.
      choose('pointer'); choose('keyboard');
      expect(runAuditedSavedSearchDraft).toHaveBeenCalledTimes(2);
      finish(applied);
      await vi.waitFor(() => expect(document.getElementById('nsp-field-finder-toast')?.textContent)
        .toBe(savedSearchDraftOutcomeMessage(applied)));
      expect(document.getElementById('other-feature-toast')?.isConnected).toBe(true);
    });

    it('keeps a newer Finder toast for its own lifetime after the old timeout fires', async () => {
      const { launcher } = mountNotificationFixture();
      vi.useFakeTimers();
      try {
        vi.mocked(runAuditedSavedSearchDraft).mockResolvedValueOnce(applied);
        launcher.click(); choose('pointer');
        await vi.advanceTimersByTimeAsync(0);
        const previous = document.getElementById('nsp-field-finder-toast')!;
        expect(previous?.textContent).toBe(savedSearchDraftOutcomeMessage(applied));
        await vi.advanceTimersByTimeAsync(2_000);
        const delegated = { outcome: 'delegated', affectedCount: 0, auditPending: false } as const;
        vi.mocked(runAuditedSavedSearchDraft).mockResolvedValueOnce(delegated);
        launcher.click(); choose('keyboard');
        await vi.advanceTimersByTimeAsync(0);
        const newer = document.getElementById('nsp-field-finder-toast')!;
        expect(newer).not.toBe(previous);
        expect(newer?.textContent).toBe(savedSearchDraftOutcomeMessage(delegated));
        await vi.advanceTimersByTimeAsync(1_500);
        expect(newer.isConnected).toBe(true);
        await vi.advanceTimersByTimeAsync(1_999);
        expect(newer.isConnected).toBe(true);
        await vi.advanceTimersByTimeAsync(1);
        expect(newer.isConnected).toBe(false);
        expect(document.getElementById('other-feature-toast')?.isConnected).toBe(true);
      } finally { await fieldOptionInspectorEntry.onDisable?.({ url: location.href }); vi.useRealTimers(); }
    });

    it.each(['disable', 'navigation'] as const)('does not recreate a notification from a late result after %s', async (retirement) => {
      const { launcher } = mountNotificationFixture();
      await firstSuccess(launcher);
      let finish!: (value: Awaited<ReturnType<typeof runAuditedSavedSearchDraft>>) => void;
      vi.mocked(runAuditedSavedSearchDraft).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
      launcher.click(); choose('keyboard');
      if (retirement === 'disable') await fieldOptionInspectorEntry.onDisable?.({ url: location.href });
      else {
        (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://td3050000.app.netsuite.com/app/center/card.nl');
        await fieldOptionInspectorEntry.onPageLoad?.({ url: location.href });
      }
      finish(applied);
      await vi.waitFor(() => expect(finderHost()).toBeNull());
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      expect(document.getElementById('nsp-field-finder-toast')).toBeNull();
      expect(document.getElementById('other-feature-toast')?.isConnected).toBe(true);
    });

    it('cleans up its current toast on disable while preserving native controls and other overlays', async () => {
      const { launcher } = mountNotificationFixture();
      const toast = await firstSuccess(launcher);
      await fieldOptionInspectorEntry.onDisable?.({ url: location.href });
      expect(toast.isConnected).toBe(false);
      expect(document.getElementById('other-feature-toast')?.isConnected).toBe(true);
      expect(document.getElementById('native-save')?.isConnected).toBe(true);
      expect((document.getElementById('authored') as HTMLTextAreaElement).value).toBe('Owner-authored text');
    });
  });

  it('filters Saved Search finder mutations to its native controls and owned surface', () => {
    document.body.innerHTML = `
      <div id="unrelated"></div>
      <input id="filterfilter" name="filterfilter" type="text" aria-label="Filter search types">
    `;
    const unrelated = document.getElementById('unrelated')!;
    const filter = document.getElementById('filterfilter')!;
    const palette = document.createElement('div');
    palette.setAttribute('data-nsp-field-finder-palette', '1');

    expect(mutationMayAffectSavedSearchFieldFinder({
      target: document.body,
      addedNodes: [unrelated],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(false);
    expect(mutationMayAffectSavedSearchFieldFinder({
      target: document.body,
      addedNodes: [filter],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(true);
    expect(mutationMayAffectSavedSearchFieldFinder({
      target: document.body,
      addedNodes: [],
      removedNodes: [filter],
    } as unknown as MutationRecord)).toBe(true);
    expect(mutationMayAffectSavedSearchFieldFinder({
      target: palette,
      addedNodes: [document.createElement('span')],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(false);
  });

  it('exports native select options without changing selected values', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Currency" data-field-name="currency">
        <span id="currency_fs_lbl" class="uir-label-span">Currency</span>
        <select id="currency" name="currency">
          <option value=""> </option>
          <option value="1">CAD</option>
          <option value="2" selected>USD</option>
        </select>
      </div>
    `;
    (document.getElementById('currency') as HTMLSelectElement).value = '2';

    const report = inspectFieldOptions(document, 'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=1&e=T');

    expect(report.fields).toHaveLength(1);
    expect(report.fields[0]).toMatchObject({
      fieldId: 'currency',
      kind: 'select',
      label: 'Currency',
      optionCount: 3,
      selectedCount: 1,
    });
    expect(report.fields[0].options.map((option) => [option.value, option.text, option.selected])).toEqual([
      ['', '', false],
      ['1', 'CAD', false],
      ['2', 'USD', true],
    ]);
    expect((document.getElementById('currency') as HTMLSelectElement).value).toBe('2');
  });

  it('exports NetSuite multiselect options from serialized data attributes', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Contexts" data-field-name="initcontexts">
        <span id="initcontexts_fs_lbl" class="uir-label-span">Contexts</span>
        <span id="initcontexts_fs" class="uir-field-input uir-multiselect">
          <div
            class="ns-multi-dropdown"
            data-name="initcontexts"
            data-options='[{"value":"CLIENT","text":"Client"},{"value":"WORKFLOW","text":"Workflow"},{"value":"RESTLET","text":"RESTlet"}]'
            data-selected="[0,2]">
          </div>
          <div tabindex="0" role="listbox" class="dropdownDiv" nlmultidropdown="initcontexts_8"></div>
        </span>
      </div>
    `;

    const report = inspectFieldOptions(document, 'https://td3050000.app.netsuite.com/app/common/workflow/setup/workflowwizard.nl');

    expect(report.fields).toHaveLength(1);
    expect(report.fields[0]).toMatchObject({
      fieldId: 'initcontexts',
      kind: 'multiselect',
      label: 'Contexts',
      optionCount: 3,
      selectedCount: 2,
    });
    expect(report.fields[0].options.map((option) => [option.value, option.text, option.selected, option.source])).toEqual([
      ['CLIENT', 'Client', true, 'netsuite-multiselect-data'],
      ['WORKFLOW', 'Workflow', false, 'netsuite-multiselect-data'],
      ['RESTLET', 'RESTlet', true, 'netsuite-multiselect-data'],
    ]);
  });

  it('falls back to visible multiselect DOM rows when serialized options are unavailable', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Subsidiaries" data-field-name="subsidiary">
        <span id="subsidiary_fs_lbl" class="uir-label-span">Subsidiaries</span>
        <span id="subsidiary_fs" class="uir-field-input uir-multiselect">
          <div role="listbox" class="dropdownDiv" nlmultidropdown="subsidiary_3">
            <table><tbody>
              <tr><td class="dropdownSelected" id="row_subsidiary_3_0" role="option">Parent Company</td></tr>
              <tr><td class="dropdownNotSelected" id="row_subsidiary_3_1" role="option">CP Quebec</td></tr>
            </tbody></table>
          </div>
        </span>
      </div>
    `;

    const report = inspectFieldOptions(document);

    expect(report.fields).toHaveLength(1);
    expect(report.fields[0]).toMatchObject({
      fieldId: 'subsidiary',
      kind: 'multiselect',
      optionCount: 2,
      selectedCount: 1,
    });
    expect(report.fields[0].options.map((option) => [option.text, option.selected, option.source])).toEqual([
      ['Parent Company', true, 'netsuite-multiselect-dom'],
      ['CP Quebec', false, 'netsuite-multiselect-dom'],
    ]);
  });

  it('renders a panel and markdown export', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Type" data-field-name="type">
        <span id="type_fs_lbl" class="uir-label-span">Type</span>
        <select id="type" name="type"><option value="A" selected>Account</option></select>
      </div>
    `;
    const container = document.createElement('section');
    document.body.append(container);

    renderFieldOptionInspectorPanel(container);
    const markdown = serializeFieldOptionsToMarkdown(inspectFieldOptions(document, 'https://example.app.netsuite.com/app/test.nl'));

    expect(container.textContent).toContain('1 select or NetSuite multiselect field(s) detected');
    expect(container.textContent).toContain('Field Finder (1)');
    expect(container.textContent).toContain('Type (type)');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Copy JSON',
      'Copy Markdown',
      'Copy ID',
      'Go',
    ]);
    expect(markdown).toContain('## Type (type)');
    expect(markdown).toContain('| yes | no | 0 | A | Account | native-select |');
  });

  it('filters visible dropdown options without changing the native selection', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Search Field" data-field-name="field">
        <span id="field_fs_lbl" class="uir-label-span">Search Field</span>
        <select id="field" name="field">
          <option value="entity" selected>Customer</option>
          <option value="tranid">Document Number</option>
          <option value="salesrep">Sales Rep</option>
        </select>
      </div>
    `;
    const select = document.getElementById('field') as HTMLSelectElement;
    const container = document.createElement('section');
    document.body.append(container);

    renderFieldOptionInspectorPanel(container);
    const search = container.querySelector<HTMLInputElement>('input[type="search"]');
    expect(search).toBeTruthy();

    search!.value = 'sales';
    search!.dispatchEvent(new Event('input'));

    expect(container.textContent).toContain('Sales Rep');
    expect(container.textContent).not.toContain('Document Number');
    expect(select.value).toBe('entity');
  });

  it('keeps unknown native selector names inspectable without bypassing the draft writer', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Filter search fields">
        <input id="filter_search_fields" type="search" placeholder="Filter search fields">
        <select id="searchfield" name="searchfield">
          <option value="">- Select -</option>
          <option value="internalid">Internal ID</option>
          <option value="custbody_region">Region</option>
          <option value="formulatext">Formula (Text)</option>
          <option value="transaction.amount">Transaction : Amount</option>
          <option value="entityid">Name</option>
          <option value="email">Email</option>
          <option value="isinactive">Inactive</option>
          <option value="createddate">Date Created</option>
          <option value="lastmodifieddate">Last Modified</option>
        </select>
        <button type="button">Add</button>
      </div>
    `;
    const nativeFilter = document.getElementById('filter_search_fields') as HTMLInputElement;
    Object.defineProperty(nativeFilter, 'offsetParent', { value: document.body });
    const select = document.getElementById('searchfield') as HTMLSelectElement;
    const nativeInput = vi.fn();
    const nativeChange = vi.fn();
    select.addEventListener('input', nativeInput);
    select.addEventListener('change', nativeChange);
    const nativeAdd = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Add')!;
    const addSpy = vi.fn(); nativeAdd.addEventListener('click', addSpy);

    expect(collectSavedSearchFieldCatalog(document)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'internalid', label: 'Internal ID', category: 'standard' }),
      expect.objectContaining({ id: 'custbody_region', category: 'custom' }),
      expect.objectContaining({ id: 'formulatext', category: 'formula' }),
      expect.objectContaining({ id: 'transaction.amount', category: 'related' }),
    ]));

    nativeFilter.focus();
    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    expect(finderHost()?.hidden).toBe(false);
    const row = finderRows()
      .find((candidate) => candidate.textContent?.includes('Internal ID'))!;
    row.click();
    await vi.waitFor(() => expect(finderRoot()?.textContent).toContain(savedSearchDraftOutcomeMessage({ outcome: 'blocked', affectedCount: 0, auditPending: false })));

    expect(select.value).toBe('');
    expect(nativeInput).not.toHaveBeenCalled();
    expect(nativeChange).not.toHaveBeenCalled();
    expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
    expect(addSpy).not.toHaveBeenCalled();
    expect(Array.from(document.querySelectorAll('button')).some((button) => button.textContent === 'Add')).toBe(true);
    expect(finderHost()?.hidden).toBe(false);
  });

  it('routes keyboard selection from the native Filter by Name or ID input through the audited writer', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-nsps-label="Criteria">
        <input id="criteria_filter" type="text" placeholder="Filter by Name or ID">
        <select id="criteriafield" name="field">
          <option value="">- Select -</option><option value="internalid">Internal ID</option><option value="entityid">Name</option>
          <option value="email">Email</option><option value="isinactive">Inactive</option><option value="createddate">Date Created</option>
          <option value="lastmodifieddate">Last Modified</option><option value="custbody_region">Region</option><option value="salesrep">Sales Rep</option>
        </select>
      </div>`;
    const filter = document.getElementById('criteria_filter') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    const select = document.getElementById('criteriafield') as HTMLSelectElement;
    const nativeChange = vi.fn();
    select.addEventListener('change', nativeChange);
    vi.mocked(runAuditedSavedSearchDraft).mockResolvedValue({ outcome: 'applied', affectedCount: 1, auditPending: false });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    const query = finderQuery<HTMLInputElement>('.nsp-field-finder-query')!;
    query.value = 'internal';
    query.dispatchEvent(new Event('input'));
    query.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeTruthy();
    await vi.waitFor(() => expect(runAuditedSavedSearchDraft).toHaveBeenCalledWith(expect.objectContaining({
      request: { action: 'select', dropdownName: 'field', inputId: select.id, fieldValues: ['internalid'] },
      target: select, isCurrent: expect.any(Function), signal: expect.any(AbortSignal),
    })));
    // The facade mock did not touch NetSuite; the UI must not supply its own writes.
    expect(select.value).toBe('');
    expect(nativeChange).not.toHaveBeenCalled();
  });

  it('replaces a stale Finder style and launcher left by another loaded build', () => {
    document.head.insertAdjacentHTML('beforeend', '<style id="nsp-field-finder-style">.nsp-field-finder-launcher{position:static}</style>');
    document.body.innerHTML = `
      <div class="uir-field-wrapper"><input id="inpt_filterfilter_3" name="inpt_filterfilter" type="text" placeholder="Filter by Name or ID">
        <button data-nsp-field-finder-launcher="1" data-nsp-field-finder-target="inpt_filterfilter_3">old</button>
        <div class="ns-dropdown" data-name="filterfilter" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </div>`;
    const filter = document.getElementById('inpt_filterfilter_3') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });

    const launcher = document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher');
    expect(document.getElementById('nsp-field-finder-style')).toBeNull();
    expect(finderRoot()?.querySelector('style')?.textContent).toContain('.nsp-field-finder-toolbar');
    expect(launcher?.querySelector('svg')).not.toBeNull();
    expect(launcher?.dataset.nspFieldFinderVersion).toBeTruthy();
  });

  it('also hides a tooltip wrapper that NetSuite attaches after the native dropdown', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_filterfilter_3" name="inpt_filterfilter" type="text" placeholder="Filter by Name or ID"></span>
      <div class="ns-dropdown" data-name="filterfilter" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>`;
    const filter = document.getElementById('inpt_filterfilter_3') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')?.hidden).toBe(false));

    const tooltipWrapper = document.createElement('div'); tooltipWrapper.className = 'uir-tooltip uir-tooltip-dropdown';
    const tooltip = document.createElement('div'); tooltip.className = 'uir-tooltip-content';
    const dropdown = document.createElement('div'); dropdown.className = 'dropdownDiv nsp-field-finder-dropdown-suppressed';
    tooltip.append(dropdown); tooltipWrapper.append(tooltip); document.body.append(tooltipWrapper);
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    expect(tooltip.hasAttribute('data-nsp-field-option-inspector-native')).toBe(true);
    expect(tooltipWrapper.hasAttribute('data-nsp-field-option-inspector-native')).toBe(true);
  });

  it('selects a Criteria field through the Classic NetSuite dropdown controller', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_filterfilter_3" name="inpt_filterfilter" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="filterfilter" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </span>`;
    const filter = document.getElementById('inpt_filterfilter_3') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    vi.mocked(runAuditedSavedSearchDraft).mockResolvedValue({
      outcome: 'applied', affectedCount: 1, auditPending: false,
    });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    finderQuery<HTMLElement>('.nsp-field-finder-row')!.click();
    await vi.waitFor(() => expect(runAuditedSavedSearchDraft).toHaveBeenCalled());

    expect(runAuditedSavedSearchDraft).toHaveBeenCalledWith(expect.objectContaining({
      request: { dropdownName: 'filterfilter', fieldValues: ['internalid'], inputId: filter.id, action: 'select' },
      target: filter, isCurrent: expect.any(Function), signal: expect.any(AbortSignal),
    }));
  });

  it('delegates a Criteria related join to the native NetSuite dropdown controller', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_filterfilter_3" name="inpt_filterfilter" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="filterfilter" data-options='[{"value":"LA","text":"Login Audit Trail Fields..."}]'></div>
      </span>`;
    const filter = document.getElementById('inpt_filterfilter_3') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    vi.mocked(runAuditedSavedSearchDraft).mockResolvedValue({
      outcome: 'delegated', affectedCount: 0, auditPending: false,
    });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    finderQuery<HTMLElement>('.nsp-field-finder-row')!.click();

    await vi.waitFor(() => expect(runAuditedSavedSearchDraft).toHaveBeenCalledWith(expect.objectContaining({
      request: { dropdownName: 'filterfilter', fieldValues: ['LA'], inputId: filter.id, action: 'select' },
      target: filter, isCurrent: expect.any(Function), signal: expect.any(AbortSignal),
    })));
    await vi.waitFor(() => expect(finderHost()?.hidden).toBe(true));
  });

  it('lays out Finder controls in a category row and a search/action row', () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </span>`;
    const filter = document.getElementById('inpt_rffield_15') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();

    const rows = finderRoot()!.querySelectorAll('.nsp-field-finder-toolbar-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Field Finder');
    expect(rows[0].querySelector('.nsp-field-finder-toolbar-actions')).not.toBeNull();
    expect(rows[1].querySelector('.nsp-field-finder-query')).not.toBeNull();
    expect(rows[1].querySelector('.nsp-field-finder-filter')).not.toBeNull();
    const pin = rows[0].querySelector<HTMLButtonElement>('.nsp-field-finder-pin')!;
    pin.click();
    expect(pin.getAttribute('aria-pressed')).toBe('true');
    expect(finderQuery('.nsp-field-finder-status')?.textContent).toContain('Finder pinned');
  });

  it('keeps Remove below isolated from the native Move To Bottom action', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </span>
      <div id="native-action-bar"><button class="pgBntG">Move To Bottom</button></div>`;
    const filter = document.getElementById('inpt_rffield_15') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    const nativeBar = document.getElementById('native-action-bar')!;
    const nativeAction = vi.fn();
    nativeBar.addEventListener('click', nativeAction);
    vi.stubGlobal('confirm', vi.fn(() => true));
    vi.mocked(runAuditedSavedSearchDraft).mockResolvedValue({
      outcome: 'applied', affectedCount: 3, auditPending: false,
    });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    const removeBelow = document.querySelector<HTMLButtonElement>('[data-nsp-remove-results-below]')!;
    removeBelow.click();

    await vi.waitFor(() => expect(runAuditedSavedSearchDraft).toHaveBeenCalledWith(expect.objectContaining({
      request: { dropdownName: 'rffield', inputId: filter.id, action: 'removeBelow' },
      target: filter, isCurrent: expect.any(Function), signal: expect.any(AbortSignal),
    })));
    expect(nativeAction).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(removeBelow.disabled).toBe(false));
    expect(removeBelow.className).toContain('nsp-remove-results-below');
  });

  it('uses Redwood’s native Results button wrapper and separator contract', () => {
    document.body.setAttribute('data-page-theme', 'redwood');
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </span>
      <table><tbody><tr><td class="uir-button-wrapper" data-button-id="returnfields_tobottom"><div id="tbl_returnfields_tobottom"><div id="tr_returnfields_tobottom">
        <button class="uir-button" type="button">Move To Bottom</button>
      </div></div></td></tr></tbody></table>`;
    const filter = document.getElementById('inpt_rffield_15') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });

    const removeBelow = document.querySelector<HTMLButtonElement>('[data-nsp-remove-results-below]')!;
    const wrapper = removeBelow.closest<HTMLTableCellElement>('td.uir-button-wrapper');
    const separator = wrapper?.previousElementSibling as HTMLTableCellElement | null;
    expect(wrapper?.dataset.nspRemoveResultsBelowHost).toBe(filter.id);
    expect(wrapper?.querySelector('div > div > button')).toBe(removeBelow);
    expect(separator?.className).toBe('uir-machinebutton-separator');
    expect(separator?.querySelector('span')?.textContent).toBe('\u00a0');
  });

  it('adds a Classic Results field and closes the Finder by default', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </span>`;
    const filter = document.getElementById('inpt_rffield_15') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    vi.mocked(runAuditedSavedSearchDraft).mockResolvedValue({
      outcome: 'applied', affectedCount: 1, line: 4, auditPending: false,
    });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    finderQuery<HTMLElement>('.nsp-field-finder-row')!.click();
    await vi.waitFor(() => expect(runAuditedSavedSearchDraft).toHaveBeenCalled());

    expect(runAuditedSavedSearchDraft).toHaveBeenCalledWith(expect.objectContaining({
      request: { dropdownName: 'rffield', fieldValues: ['internalid'], inputId: filter.id, action: 'add' },
      target: filter, isCurrent: expect.any(Function), signal: expect.any(AbortSignal),
    }));
    await vi.waitFor(() => expect(finderHost()?.hidden).toBe(true));
    await vi.waitFor(() => expect(finderQuery('.nsp-field-finder-status')?.textContent).toContain('added'));
  });

  it('snapshots visible Results occurrences, removes row via trash button, and updates badges', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"},{"value":"account","text":"Account"}]'></div>
      </span>
      <table id="returnfields_splits"><tbody>
        <tr id="returnfields_row_1" data-line-number="1"><td class="uir-grippy"></td><td data-field-name="rffield">Internal ID</td></tr>
        <tr id="returnfields_row_2" data-line-number="2"><td class="uir-grippy"></td><td data-field-name="rffield">Account</td></tr>
      </tbody></table>`;
    const filter = document.getElementById('inpt_rffield_15') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    vi.mocked(runAuditedSavedSearchDraft).mockResolvedValue({
      outcome: 'applied', affectedCount: 1, auditPending: false,
    });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();

    // Occurrence badges should be present
    const occurrences = finderRoot()!.querySelectorAll('.nsp-field-finder-occurrence');
    expect(occurrences).toHaveLength(2);
    // Grid rows are sorted alphabetically: Account is first (#2), Internal ID is second (#1)
    expect(occurrences[0].textContent).toContain('#2');
    expect(occurrences[1].textContent).toContain('#1');

    // Click trash button on row 2 (Account)
    const removeBtn = occurrences[0].querySelector<HTMLButtonElement>('.nsp-field-finder-remove')!;
    // This UI-only fixture removes the native row when its existing mocked
    // writer is invoked. Removing it before the click is a stale gesture and
    // must now be refused before writer dispatch.
    vi.mocked(runAuditedSavedSearchDraft).mockImplementationOnce(async () => {
      document.getElementById('returnfields_row_2')?.remove();
      return { outcome: 'applied', affectedCount: 1, auditPending: false };
    });
    removeBtn.click();

    await vi.waitFor(() => expect(runAuditedSavedSearchDraft).toHaveBeenCalledWith(expect.objectContaining({
      request: { dropdownName: 'rffield', inputId: filter.id, action: 'remove', line: 1 },
      target: filter, isCurrent: expect.any(Function), signal: expect.any(AbortSignal),
    })));

    // After deletion and resync, only #1 should remain
    await vi.waitFor(() => {
      const updatedOccurrences = finderRoot()!.querySelectorAll('.nsp-field-finder-occurrence');
      expect(updatedOccurrences).toHaveLength(1);
      expect(updatedOccurrences[0].textContent).toContain('#1');
    });
  });

  it('resyncs Results occurrences when nsp-field-finder-resync is dispatched', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"},{"value":"account","text":"Account"}]'></div>
      </span>
      <table id="returnfields_splits"><tbody>
        <tr id="returnfields_row_1" data-line-number="1"><td class="uir-grippy"></td><td data-field-name="rffield">Internal ID</td></tr>
        <tr id="returnfields_row_2" data-line-number="2"><td class="uir-grippy"></td><td data-field-name="rffield">Account</td></tr>
      </tbody></table>`;
    const filter = document.getElementById('inpt_rffield_15') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();

    expect(finderRoot()!.querySelectorAll('.nsp-field-finder-occurrence')).toHaveLength(2);

    // Simulate NetSuite removing row 2 (e.g. via Remove below)
    document.getElementById('returnfields_row_2')?.remove();
    const palette = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!;
    palette.dispatchEvent(new CustomEvent('nsp-field-finder-resync'));

    const updatedOccurrences = finderRoot()!.querySelectorAll('.nsp-field-finder-occurrence');
    expect(updatedOccurrences).toHaveLength(1);
    expect(updatedOccurrences[0].textContent).toContain('#1');
  });

  it('accurately captures Results occurrences when a row is in active edit mode', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"},{"value":"account","text":"Account"}]'></div>
      </span>
      <table id="returnfields_splits"><tbody>
        <tr id="returnfields_row_1" data-line-number="1"><td class="uir-grippy"></td><td data-field-name="rffield">Internal ID</td></tr>
        <tr id="returnfields_row_2" data-line-number="2" class="uir-machine-row-focused listfocusedrow">
          <td class="uir-grippy"></td>
          <td data-field-name="rffield">
            <span class="nldropdown">
              <input type="text" name="inpt_rffield" class="dropdownInput textbox" value="Account">
              <input type="hidden" name="rffield" value="account">
            </span>
            More Options (function() { window.foo = 1; }())
          </td>
        </tr>
      </tbody></table>`;
    const filter = document.getElementById('inpt_rffield_15') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();

    const occurrences = Array.from(finderRoot()!.querySelectorAll('.nsp-field-finder-occurrence')).map((el) => el.textContent);
    expect(occurrences).toHaveLength(2);
    expect(occurrences).toEqual(expect.arrayContaining([expect.stringContaining('#1'), expect.stringContaining('#2')]));
  });

  it('keeps the native Criteria dropdown hidden until its selection completes', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_filterfilter_3" name="inpt_filterfilter" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="filterfilter" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </span>`;
    const filter = document.getElementById('inpt_filterfilter_3') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    let completeSelection: ((result: Awaited<ReturnType<typeof runAuditedSavedSearchDraft>>) => void) | undefined;
    vi.mocked(runAuditedSavedSearchDraft).mockImplementation(() => new Promise((resolve) => { completeSelection = resolve; }));

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    finderQuery<HTMLElement>('.nsp-field-finder-row')!.click();

    const nativeControl = filter.closest('.nldropdown') as HTMLElement;
    expect(document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')?.hidden).toBe(true);
    expect(nativeControl.hasAttribute('data-nsp-field-option-inspector-native')).toBe(true);

    completeSelection?.({ outcome: 'applied', affectedCount: 1, auditPending: false });
    await vi.waitFor(() => expect(nativeControl.hasAttribute('data-nsp-field-option-inspector-native')).toBe(false));
  });

  it.each([
    { outcome: 'blocked', affectedCount: 0, auditPending: false },
    { outcome: 'delegated', affectedCount: 0, auditPending: true },
    { outcome: 'applied', affectedCount: 1, auditPending: true },
  ] as const)('restores the inline Criteria value when selection returns to inspection: $outcome / auditPending=$auditPending', async (result) => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_filterfilter_3" name="inpt_filterfilter" type="text" value="Internal ID" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="filterfilter" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </span><div class="dropdownDiv">Native floating options</div>`;
    const filter = document.getElementById('inpt_filterfilter_3') as HTMLInputElement;
    const nativeControl = filter.closest('.nldropdown') as HTMLElement;
    const nativePopup = document.querySelector('.dropdownDiv') as HTMLElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    let completeSelection: ((value: Awaited<ReturnType<typeof runAuditedSavedSearchDraft>>) => void) | undefined;
    vi.mocked(runAuditedSavedSearchDraft).mockImplementation(() => new Promise((resolve) => { completeSelection = resolve; }));
    mountSavedSearchFieldFinderLauncher({ url: location.href });
    document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher')!.click();
    finderQuery<HTMLElement>('.nsp-field-finder-row')!.click();

    // The selection handoff, unlike ordinary inspection, retains its mask
    // until the typed controller outcome is known.
    expect(finderHost()?.hidden).toBe(true);
    expect(nativeControl.hasAttribute('data-nsp-field-option-inspector-native')).toBe(true);
    completeSelection?.(result);
    await vi.waitFor(() => expect(finderHost()?.hidden).toBe(false));
    expect(nativeControl.hasAttribute('data-nsp-field-option-inspector-native')).toBe(false);
    expect(nativePopup.hasAttribute('data-nsp-field-option-inspector-native')).toBe(true);
    expect(filter.value).toBe('Internal ID');
    finderQuery<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click();
    expect(nativePopup.hasAttribute('data-nsp-field-option-inspector-native')).toBe(false);
    expect(filter.value).toBe('Internal ID');
  });

  it('does not fake a Criteria selection when the page controller is unavailable', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_filterfilter_3" name="inpt_filterfilter" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="filterfilter" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
        <input id="hddn_filterfilter_3" name="filterfilter" type="hidden" value="">
      </span>`;
    const filter = document.getElementById('inpt_filterfilter_3') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    vi.mocked(runAuditedSavedSearchDraft).mockResolvedValue({ outcome: 'blocked', affectedCount: 0, auditPending: false });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    finderQuery<HTMLElement>('.nsp-field-finder-row')!.click();

    await vi.waitFor(() => expect(document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')?.hidden).toBe(false));
    expect(document.getElementById('hddn_filterfilter_3')?.getAttribute('value')).toBe('');
    expect(filter.value).toBe('');
  });

  it('waits for a Redwood filter rendered after the feature lifecycle starts and cleans up', async () => {
    const scope = new LifecycleScope();
    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42', scope });
    document.body.innerHTML = `
      <div class="uir-field-wrapper"><input id="inpt_filterfilter_3" name="inpt_filterfilter" type="text">
        <div class="ns-dropdown" data-name="filterfilter" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </div>`;
    const filter = document.getElementById('inpt_filterfilter_3') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    await vi.waitFor(() => expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeTruthy());
    expect(filter.parentElement?.classList.contains('nsp-field-finder-control-host')).toBe(false);
    expect(document.querySelector('.nsp-field-finder-launcher')?.parentElement).toBe(filter.parentElement);
    document.body.insertAdjacentHTML('beforeend', '<div class="uir-field-wrapper"><input id="inpt_filterfilter_8" name="inpt_filterfilter" type="text"><div class="ns-dropdown" data-name="filterfilter" data-options=\'[{"value":"internalid","text":"Internal ID"}]\'></div></div>');
    const nextFilter = document.getElementById('inpt_filterfilter_8') as HTMLInputElement;
    Object.defineProperty(nextFilter, 'offsetParent', { value: document.body });
    await vi.waitFor(() => expect(document.querySelectorAll('.nsp-field-finder-launcher')).toHaveLength(2));
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    expect(document.querySelector('[data-nsp-field-finder-palette="1"]')?.hasAttribute('hidden')).toBe(false);
    await scope.dispose();
    expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
  });

  it('disconnects the Finder native-dropdown observer when its lifecycle is disposed', async () => {
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 0, activeSubscriptions: 0 });
    // Call-through spies retain real mutation delivery and identify each owner
    // by its observed root/options instead of a global constructor count.
    const observe = vi.spyOn(window.MutationObserver.prototype, 'observe');
    const disconnect = vi.spyOn(window.MutationObserver.prototype, 'disconnect');
    const scope = new LifecycleScope();
    try {
      document.body.innerHTML = `
        <span class="nldropdown"><input id="inpt_filterfilter_3" name="inpt_filterfilter" type="text" placeholder="Filter by Name or ID">
          <div class="ns-dropdown" data-name="filterfilter" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
        </span>`;
      const filter = document.getElementById('inpt_filterfilter_3') as HTMLInputElement;
      Object.defineProperty(filter, 'offsetParent', { value: document.body });
      const nativeControl = filter.closest<HTMLElement>('.nldropdown')!;
      const nativeMarkup = nativeControl.outerHTML;
      const nativeValue = filter.value;

      mountSavedSearchFieldFinderLauncher({
        url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42',
        scope,
      });
      (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
      const observerFor = (root: Node): MutationObserver => {
        const owners = new Set(observe.mock.calls.flatMap(([target], index) => target === root ? [observe.mock.contexts[index]] : []));
        expect(owners.size).toBe(1);
        return [...owners][0] as MutationObserver;
      };
      const nativeObserver = observerFor(document.body);
      const themeObserver = observerFor(document);
      const lifetimeObserver = observerFor(document.documentElement);
      expect(nativeObserver).not.toBe(themeObserver);
      expect(nativeObserver).not.toBe(lifetimeObserver);
      expect(observe).toHaveBeenCalledWith(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
      expect(observe).toHaveBeenCalledWith(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-theme', 'src'] });
      expect(observe).toHaveBeenCalledWith(document.documentElement, { childList: true, subtree: true, attributes: true,
        attributeFilter: ['aria-label', 'data-ns-role', 'data-role-name', 'disabled', 'id', 'readonly', 'title'], characterData: true });

      const nativeMenu = document.createElement('div');
      nativeMenu.className = 'dropdownDiv';
      const menuMarkup = nativeMenu.outerHTML;
      document.body.append(nativeMenu);
      await vi.waitFor(() => expect(nativeMenu.hasAttribute('data-nsp-field-option-inspector-native')).toBe(true));

      await scope.dispose();

      for (const observer of new Set(observe.mock.contexts)) expect(disconnect.mock.contexts).toContain(observer);
      expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 0, activeSubscriptions: 0 });
      expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
      expect(document.querySelector('.nsp-field-finder-launcher')).toBeNull();
      expect(document.getElementById(filter.id)).toBe(filter);
      expect(filter.value).toBe(nativeValue);
      expect(nativeControl.outerHTML).toBe(nativeMarkup);
      expect(nativeMenu.outerHTML).toBe(menuMarkup);
      const laterNativeMenu = document.createElement('div');
      laterNativeMenu.className = 'dropdownDiv';
      document.body.append(laterNativeMenu);
      expect(nativeObserver.takeRecords()).toEqual([]);
      expect(laterNativeMenu.hasAttribute('data-nsp-field-option-inspector-native')).toBe(false);
      expect(runAuditedSavedSearchDraft).not.toHaveBeenCalled();
    } finally {
      await scope.dispose();
      observe.mockRestore();
      disconnect.mockRestore();
    }
  });

  it('mounts Results launchers before NetSuite reveals the Results tab controls', () => {
    document.body.innerHTML = `
      <div hidden><span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text">
        <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </span></div>
      <div hidden><span class="nldropdown"><input id="inpt_dffield_19" name="inpt_dffield" type="text">
        <div class="ns-dropdown" data-name="dffield" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </span></div>`;

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });

    expect(Array.from(document.querySelectorAll<HTMLButtonElement>('.nsp-field-finder-launcher')).map((button) => button.dataset.nspFieldFinderTarget))
      .toEqual(expect.arrayContaining(['inpt_rffield_15', 'inpt_dffield_19']));
  });

  it('reanchors a Results launcher when NetSuite rebuilds its machine cell', () => {
    document.body.innerHTML = `
      <span class="uir-field" id="result-cell"><span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text">
        <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
      </span></span>`;
    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    const cell = document.getElementById('result-cell')!;
    const firstHost = cell.querySelector('.nldropdown')!;
    expect(document.querySelector('.nsp-field-finder-launcher')?.parentElement).toBe(firstHost);

    cell.innerHTML = `<span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text">
      <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
    </span>`;
    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });

    const rebuiltHost = cell.querySelector('.nldropdown')!;
    expect(Array.from(document.querySelectorAll<HTMLButtonElement>('.nsp-field-finder-launcher')).map((button) => ({ target: button.dataset.nspFieldFinderTarget, parent: button.parentElement }))).toEqual([{ target: 'inpt_rffield_15', parent: rebuiltHost }]);
    expect(document.querySelector('.nsp-field-finder-launcher')?.parentElement).toBe(rebuiltHost);
  });

  it('provides a dedicated name-or-ID query without batch controls on Criteria', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper"><input id="criteria_filter" type="text" placeholder="Filter by Name or ID">
        <select id="criteriafield" name="criteriafield"><option value="">- Select -</option><option value="internalid">Internal ID</option><option value="email">Email</option><option value="entityid">Name</option><option value="isinactive">Inactive</option><option value="createddate">Date Created</option><option value="lastmodifieddate">Last Modified</option><option value="salesrep">Sales Rep</option><option value="custbody_region">Region</option></select>
      </div>`;
    const filter = document.getElementById('criteria_filter') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    const query = finderQuery<HTMLInputElement>('.nsp-field-finder-query')!;
    query.value = 'email'; query.dispatchEvent(new Event('input'));
    expect(finderQuery('.nsp-field-finder-row')?.textContent).toContain('Email');
    expect(finderQuery('.nsp-field-finder-row input[type="checkbox"]')).toBeNull();
    expect(Array.from(finderRoot()!.querySelectorAll('button')).some((button) => button.textContent?.startsWith('Prepare selected'))).toBe(false);
  });

  it('does not expose batch selection for a Criteria native multiselect', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper"><input id="criteria_filter" type="text" placeholder="Filter by Name or ID">
        <select id="criteriafield" name="criteriafield" multiple><option value="internalid">Internal ID</option><option value="email">Email</option><option value="entityid">Name</option><option value="isinactive">Inactive</option><option value="createddate">Date Created</option><option value="lastmodifieddate">Last Modified</option><option value="salesrep">Sales Rep</option><option value="custbody_region">Region</option><option value="department">Department</option></select>
      </div>`;
    const filter = document.getElementById('criteria_filter') as HTMLInputElement;
    const selector = document.getElementById('criteriafield') as HTMLSelectElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    expect(finderQuery('.nsp-field-finder-row input[type="checkbox"]')).toBeNull();
    expect(Array.from(finderRoot()!.querySelectorAll('button')).some((button) => button.textContent?.startsWith('Apply selected'))).toBe(false);
    expect(Array.from(selector.selectedOptions)).toHaveLength(0);
  });

  it('applies multiple non-related Classic Results fields and leaves join launchers unchecked', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"},{"value":"email","text":"Email"},{"value":"LA","text":"Login Audit Trail Fields..."}]'></div>
      </span>`;
    const filter = document.getElementById('inpt_rffield_15') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    vi.mocked(runAuditedSavedSearchDraft)
      .mockResolvedValueOnce({ outcome: 'applied', affectedCount: 1, line: 4, auditPending: false })
      .mockResolvedValueOnce({ outcome: 'applied', affectedCount: 1, line: 5, auditPending: false });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    const findRow = (text: string) => finderRows().find((row) => row.textContent?.includes(text));
    findRow('Internal ID')?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
    findRow('Email')?.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
    expect(findRow('Login Audit Trail Fields...')?.querySelector('input[type="checkbox"]')).toBeNull();
    Array.from(finderRoot()!.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Apply selected (2)')?.click();

    await vi.waitFor(() => expect(runAuditedSavedSearchDraft).toHaveBeenCalledTimes(2));
    expect(vi.mocked(runAuditedSavedSearchDraft).mock.calls.map(([{ request }]) => request.fieldValues?.[0]).sort())
      .toEqual(['email', 'internalid']);
    await vi.waitFor(() => expect(finderQuery('.nsp-field-finder-status')?.textContent).toContain('2 Results fields added'));
  });

  it('expands Results joins in place and adds a joined child through the native join context', async () => {
    window.history.replaceState(null, '', '/app/common/search/search.nl?id=42&e=T');
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID">
        <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"internalid","text":"Internal ID"},{"value":"LA","text":"Login Audit Trail Fields..."},{"value":"US","text":"User Fields..."}]'></div>
      </span>`;
    const filter = document.getElementById('inpt_rffield_15') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => `
      <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"loginAuditTrail.internalid","text":"Internal ID"}]'></div>` })));
    vi.mocked(runAuditedSavedSearchDraft).mockResolvedValue({
      outcome: 'applied', affectedCount: 1, line: 6, auditPending: false,
    });

    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    const join = finderRows().find((row) => row.textContent?.includes('Login Audit Trail Fields...'))!;
    join.click();
    await vi.waitFor(() => expect(finderQuery('.nsp-field-finder-related-child')?.textContent).toContain('Login Audit Trail: Internal ID'));
    const rows = finderRows();
    expect(rows.indexOf(finderQuery('.nsp-field-finder-related-child') as HTMLElement)).toBe(rows.indexOf(finderQuery('.nsp-field-finder-related-join') as HTMLElement) + 1);
    expect(finderQuery('.nsp-field-finder-related-child input[type="checkbox"]')).toBeNull();

    (finderQuery('.nsp-field-finder-related-child') as HTMLElement).click();
    await vi.waitFor(() => expect(runAuditedSavedSearchDraft).toHaveBeenCalledWith(expect.objectContaining({
      request: { dropdownName: 'rffield', inputId: filter.id, fieldValues: ['loginAuditTrail.internalid'], joinId: 'LA', fieldLabel: 'Login Audit Trail: Internal ID', action: 'add' },
      target: filter, isCurrent: expect.any(Function), signal: expect.any(AbortSignal),
    })));
    await vi.waitFor(() => expect(finderHost()?.hidden).toBe(true));
  });

  it('opens from a pointer click without refocusing the native filter', async () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper"><input id="criteria_filter" type="text" placeholder="Filter by Name or ID">
        <select id="criteriafield" name="criteriafield"><option value="">- Select -</option><option value="internalid">Internal ID</option><option value="email">Email</option><option value="entityid">Name</option><option value="isinactive">Inactive</option><option value="createddate">Date Created</option><option value="lastmodifieddate">Last Modified</option><option value="salesrep">Sales Rep</option><option value="custbody_region">Region</option></select>
      </div>`;
    const filter = document.getElementById('criteria_filter') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });
    mountSavedSearchFieldFinderLauncher({ url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42' });
    (document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher') as HTMLButtonElement).click();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(document.activeElement).not.toBe(filter);
    expect(document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')?.hidden).toBe(false);
  });

  it('reads a Redwood NetSuite filter combobox backed by ns-dropdown options', () => {
    const root = document.createElement('div');
    const dropdown = document.createElement('div'); dropdown.className = 'ns-dropdown'; dropdown.setAttribute('data-name', 'filterfilter'); dropdown.setAttribute('data-options', '[{"value":"internalid","text":"Internal ID"},{"value":"custbody_region","text":"Region"}]');
    root.append(dropdown);

    expect(collectSavedSearchFieldCatalog(root)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'internalid', label: 'Internal ID', category: 'standard' }),
      expect.objectContaining({ id: 'custbody_region', label: 'Region', category: 'custom' }),
    ]));
  });

  it('bounds Results related-field requests and parses only the matching selector options', () => {
    const url = buildSavedSearchRelatedFieldsUrl(
      'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42&e=T',
      'rffield', 'LA', 'role',
    );
    expect(url).toContain('resultjoin=LA');
    expect(url).toContain('sel=rffield');
    expect(url).toContain('mach=returnfields');
    expect(url).toContain('searchtype=role');
    expect(buildSavedSearchRelatedFieldsUrl('https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42', 'rffield', 'LA;alert(1)')).toBeUndefined();

    const fields = parseSavedSearchRelatedFieldOptions(`
      <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"loginAuditTrail.internalid","text":"Internal ID"},{"value":"loginAuditTrail.date","text":"Date"}]'></div>
      <div class="ns-dropdown" data-name="dffield" data-options='[{"value":"wrong","text":"Wrong selector"}]'></div>`,
    'rffield', 'Login Audit Trail Fields...', 'LA');
    expect(fields).toEqual([
      expect.objectContaining({ category: 'related', id: 'loginAuditTrail.internalid', joinId: 'LA', label: 'Login Audit Trail: Internal ID' }),
      expect.objectContaining({ category: 'related', id: 'loginAuditTrail.date', label: 'Login Audit Trail: Date', dataType: 'Date' }),
    ]);
  });

  it('does not mix filter operators into a field catalog', () => {
    const root = document.createElement('div');
    const fields = document.createElement('div'); fields.className = 'ns-dropdown'; fields.setAttribute('data-name', 'filterfilter'); fields.setAttribute('data-options', '[{"value":"internalid","text":"Internal ID"}]');
    const operators = document.createElement('div'); operators.className = 'ns-dropdown'; operators.setAttribute('data-name', 'defaulttextfieldfilter'); operators.setAttribute('data-options', '[{"value":"ANY","text":"Any"},{"value":"STARTSWITH","text":"starts with"}]');
    root.append(fields, operators);
    expect(collectSavedSearchFieldCatalog(root)).toEqual([expect.objectContaining({ id: 'internalid', label: 'Internal ID' })]);
  });

  it('classifies Redwood uppercase custom and formula fields with useful data types', () => {
    const root = document.createElement('div');
    const dropdown = document.createElement('div'); dropdown.className = 'ns-dropdown'; dropdown.setAttribute('data-name', 'filterfilter'); dropdown.setAttribute('data-options', JSON.stringify([
      { value: 'CUSTRECORD_B360_ACCESS', text: 'Benchmark 360 Access (Custom)' },
      { value: 'Role_FORMULADATE', text: 'Formula (Date)' },
      { value: 'Role_ISINACTIVE', text: 'Inactive' },
      { value: 'LA', text: 'Login Audit Trail Fields...' },
      { value: 'US', text: 'User Fields...' },
    ]));
    root.append(dropdown);

    expect(collectSavedSearchFieldCatalog(root)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'CUSTRECORD_B360_ACCESS', category: 'custom', dataType: 'Unknown' }),
      expect.objectContaining({ id: 'Role_FORMULADATE', category: 'formula', dataType: 'Date' }),
      expect.objectContaining({ id: 'Role_ISINACTIVE', dataType: 'Checkbox' }),
      expect.objectContaining({ id: 'LA', category: 'related' }),
      expect.objectContaining({ id: 'US', category: 'related' }),
    ]));
  });

  it('bounds large option collections and option text on heavy Next pages', () => {
    const select = document.createElement('select');
    select.id = 'heavy_next_select';
    select.name = 'heavy_next_select';
    for (let index = 0; index < FIELD_OPTION_PER_FIELD_LIMIT + 1; index += 1) {
      const option = document.createElement('option');
      option.value = index === 0 ? 'v'.repeat(FIELD_OPTION_VALUE_LENGTH_LIMIT + 25) : String(index);
      option.textContent = index === 0 ? 't'.repeat(FIELD_OPTION_VALUE_LENGTH_LIMIT + 25) : `Option ${index}`;
      select.append(option);
    }
    document.body.append(select);

    const report = inspectFieldOptions(document, 'https://td3050000.app.netsuite.com/next/sales-order/6606');

    expect(report.fields).toHaveLength(1);
    expect(report.fields[0].optionCount).toBe(FIELD_OPTION_PER_FIELD_LIMIT + 1);
    expect(report.fields[0].options).toHaveLength(FIELD_OPTION_PER_FIELD_LIMIT);
    expect(report.fields[0].options[0].value).toHaveLength(FIELD_OPTION_VALUE_LENGTH_LIMIT);
    expect(report.fields[0].options[0].text).toHaveLength(FIELD_OPTION_VALUE_LENGTH_LIMIT);
  });

  it('reads the Next content document and renders only in the workbench document', () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <div data-nsps-type="field" data-nsps-label="Status">
        <label for="orderstatus">Status</label>
        <select id="orderstatus" name="orderstatus"><option value="B" selected>Pending Fulfillment</option></select>
      </div>`;
    const panel = panelDocument.createElement('section');
    panelDocument.body.append(panel);

    renderFieldOptionInspectorPanel(panel, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    });

    expect(panel.textContent).toContain('1 select or NetSuite multiselect field(s) detected');
    expect(panel.textContent).toContain('Status (orderstatus)');
    expect(panel.querySelectorAll('article')).not.toHaveLength(0);
    expect(contentDocument.querySelector('article')).toBeNull();
    expect(document.querySelector('article')).toBeNull();
  });

  it('is disabled by default and declares its audited draft-writing capability', () => {
    expect(fieldOptionInspectorManifest.defaultEnabled).toBe(false);
    expect(fieldOptionInspectorManifest.riskLevel).toBe('write');
    expect(fieldOptionInspectorManifest.netSuiteApis).toEqual(['dom', 'page-context']);
    expect(fieldOptionInspectorManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(fieldOptionInspectorManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'record-fields-read',
    ]);
  });

  it('mounts launcher immediately when activated dynamically via onEnable', async () => {
    document.body.innerHTML = `
      <span class="nldropdown"><input id="inpt_filterfilter_5" name="inpt_filterfilter" type="text" placeholder="Filter by Name or ID"></span>
      <div class="ns-dropdown" data-name="filterfilter" data-options='[{"value":"internalid","text":"Internal ID"}]'></div>
    `;
    const filter = document.getElementById('inpt_filterfilter_5') as HTMLInputElement;
    Object.defineProperty(filter, 'offsetParent', { value: document.body });

    await fieldOptionInspectorEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42',
    });

    const launcher = document.querySelector<HTMLButtonElement>('.nsp-field-finder-launcher');
    expect(launcher).not.toBeNull();
    expect(launcher?.querySelector('svg')).not.toBeNull();
    expect(launcher?.style.display).toBe('inline-flex');
    expect(launcher?.style.width).toBe('26px');
    expect(launcher?.style.height).toBe('24px');
    expect(launcher?.style.cursor).toBe('pointer');

    await fieldOptionInspectorEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42',
    });
    expect(document.querySelector('.nsp-field-finder-launcher')).toBeNull();
  });

  it('coexists with sublist-line-numbers without corrupting search tables or hiding the launcher', async () => {
    document.body.innerHTML = `
      <form id="search_form" name="search_form">
        <table id="critlist_splits"><tbody>
          <tr class="uir-machine-headerrow" id="critlistheader"><td class="listheadertd">Filter</td><td class="listheadertd">Description</td></tr>
          <tr class="uir-machine-row" id="critlistrow0"><td>Entity</td><td>contains Acme</td></tr>
          <tr class="uir-machine-row-focused" id="critlist_row_entry">
            <td><span class="nldropdown"><input id="inpt_filterfilter_1" name="inpt_filterfilter" type="text" placeholder="Filter by Name or ID"></span></td>
            <td><input id="description" value=""></td>
          </tr>
        </tbody></table>
        <table id="returnfields_splits"><tbody>
          <tr class="uir-machine-headerrow" id="returnfieldsheader"><td class="listheadertd">Field</td><td class="listheadertd">Summary</td></tr>
          <tr class="uir-machine-row" id="returnfieldsrow0"><td>Internal ID</td><td>Group</td></tr>
          <tr class="uir-machine-row-focused" id="returnfields_row_entry">
            <td><span class="nldropdown"><input id="inpt_rffield_2" name="inpt_rffield" type="text" placeholder="Filter by Name or ID"></span></td>
            <td><input id="summarytype" value=""></td>
          </tr>
        </tbody></table>
      </form>
    `;
    const filterCriteria = document.getElementById('inpt_filterfilter_1') as HTMLInputElement;
    Object.defineProperty(filterCriteria, 'offsetParent', { value: document.body });
    const filterResults = document.getElementById('inpt_rffield_2') as HTMLInputElement;
    Object.defineProperty(filterResults, 'offsetParent', { value: document.body });

    const searchUrl = 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=123';

    await sublistNumbersEntry.onPageLoad?.({ url: searchUrl });
    await fieldOptionInspectorEntry.onPageLoad?.({ url: searchUrl });

    // 1. Saved Search tables must NOT have any line number cells injected:
    expect(document.querySelectorAll('.pt-line-number-header')).toHaveLength(0);
    expect(document.querySelectorAll('.pt-line-number-cell')).toHaveLength(0);

    // 2. Cell indexing in critlist and returnfields must be strictly preserved:
    const critlistHeader = document.getElementById('critlistheader')!;
    expect(critlistHeader.children[0].textContent).toBe('Filter');
    expect(critlistHeader.children[1].textContent).toBe('Description');

    const critlistRow0 = document.getElementById('critlistrow0')!;
    expect(critlistRow0.children[0].textContent).toBe('Entity');

    // 3. Both launchers must be mounted beside the field inputs and clearly visible:
    const launchers = document.querySelectorAll<HTMLButtonElement>('.nsp-field-finder-launcher');
    expect(launchers).toHaveLength(2);
    expect(launchers[0].querySelector('svg')).not.toBeNull();
    expect(launchers[0].style.display).toBe('inline-flex');
    expect(launchers[0].style.width).toBe('26px');
    expect(launchers[0].style.height).toBe('24px');

    // 4. Native row structure of entry row is preserved (no extra cells pushed before input):
    const critlistEntry = document.getElementById('critlist_row_entry')!;
    expect(critlistEntry.children[0].querySelector('#inpt_filterfilter_1')).not.toBeNull();

    // 5. Cleanup restores state cleanly
    await fieldOptionInspectorEntry.onDisable?.({ url: searchUrl });
    await sublistNumbersEntry.onDisable?.();
    expect(document.querySelectorAll('.nsp-field-finder-launcher')).toHaveLength(0);
  });

  it('keeps the palette open and targets rffield when clicking the Results launcher despite background mutations', async () => {
    document.body.innerHTML = `
      <form id="main_form">
        <table id="critlist_splits"><tbody>
          <tr id="critlist_row_entry">
            <td><span class="nldropdown"><input id="inpt_filterfilter_1" name="inpt_filterfilter" type="text" placeholder="Filter by Name or ID"></span></td>
          </tr>
        </tbody></table>
        <table id="returnfields_splits"><tbody>
          <tr id="returnfields_row_entry">
            <td><span id="returnfields_rffield_fs" class="nldropdown"><input id="inpt_rffield_2" name="inpt_rffield" type="text" placeholder="Filter by Name or ID"></span></td>
          </tr>
        </tbody></table>
      </form>
    `;
    const filterCriteria = document.getElementById('inpt_filterfilter_1') as HTMLInputElement;
    Object.defineProperty(filterCriteria, 'offsetParent', { value: document.body });
    const filterResults = document.getElementById('inpt_rffield_2') as HTMLInputElement;
    Object.defineProperty(filterResults, 'offsetParent', { value: document.body });

    const searchUrl = 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=123';
    await fieldOptionInspectorEntry.onPageLoad?.({ url: searchUrl });

    const resultsLauncher = document.querySelector<HTMLButtonElement>('#returnfields_rffield_fs .nsp-field-finder-launcher')!;
    expect(resultsLauncher).toBeTruthy();

    // Click the results launcher
    resultsLauncher.click();

    let palette = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]');
    expect(palette).toBeTruthy();
    expect(palette?.hidden).toBe(false);
    expect(palette?.dataset.nspFieldFinderTarget).toBe('inpt_rffield_2');

    // Simulate background DOM mutations (like NetSuite row changes)
    const newTr = document.createElement('tr');
    newTr.innerHTML = '<td><span>New Row</span></td>';
    document.getElementById('returnfields_splits')!.querySelector('tbody')!.append(newTr);

    // Wait for mutation observer tick
    await new Promise((resolve) => window.setTimeout(resolve, 10));

    palette = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]');
    expect(palette).toBeTruthy();
    expect(palette?.hidden).toBe(false);
    expect(palette?.dataset.nspFieldFinderTarget).toBe('inpt_rffield_2');

    // Clicking the same launcher toggles it closed
    resultsLauncher.click();
    expect(palette?.hidden).toBe(true);

    await fieldOptionInspectorEntry.onDisable?.({ url: searchUrl });
  });
});
