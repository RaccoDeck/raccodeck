// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const summaryBrowserMock = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  return {
    runtime: { id: 'summary-composition-extension', sendMessage: vi.fn() },
    scripting: {
      executeScript: vi.fn(async (injection: { args: [string]; func: (source: string) => Promise<unknown> }) => ([
        { frameId: 0, result: await injection.func(...injection.args) },
      ])),
    },
    storage: {
      local: {
        clear: vi.fn(async () => { Object.keys(state).forEach(key => delete state[key]); }),
        get: vi.fn(async (keys?: string | string[] | Record<string, unknown>) => {
          const requested = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : keys ? Object.keys(keys) : Object.keys(state);
          return Object.fromEntries(requested.map(key => [key, state[key]]));
        }),
        set: vi.fn(async (next: Record<string, unknown>) => { Object.assign(state, next); }),
      },
    },
  };
});

vi.mock('wxt/browser', () => ({ browser: summaryBrowserMock }));

import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus, subscribeDomMutations } from '../src/core/observer/observer-bus';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  applySummaryTypeToAllRows,
  buildSummaryMassSetterAuditInput,
  cleanupSummaryMassSetterToolbar,
  entry,
  isSavedSearchEditPage,
  mountSummaryMassSetterToolbar,
  runAuditedSummaryApply,
  SUMMARY_OPTIONS,
} from '../src/modules/saved-search-summary-mass-setter/module.entry';
import { savedSearchSummaryMassSetterManifest } from '../src/modules/saved-search-summary-mass-setter/module.manifest';
import { registerOwnedAppearance, reserveOwnedAppearance } from '../src/core/ui-kit/owned-appearance-coordination';
import { mountSavedSearchFieldFinderLauncher } from '../src/modules/field-option-inspector/module.entry';

// Explicit SELECT compatibility fixture, not a reproduction of the native
// shared rfsummary INPUT editor or evidence of Classic/Redwood support.
const SELECT_FIXTURE = readFileSync(join('tests', 'fixtures', 'saved-search-summary-selects.html'), 'utf8');
let testUrlSequence = 0;

function mountSelectRows(count = 2): HTMLSelectElement[] {
  document.body.innerHTML = SELECT_FIXTURE;
  const rows = document.querySelectorAll('#returnfields_splits tr');
  Array.from(rows).slice(count).forEach(row => row.remove());
  return [...document.querySelectorAll<HTMLSelectElement>('#returnfields_splits select')];
}

describe('saved-search-summary-mass-setter module', () => {
  beforeEach(() => {
    cleanupSummaryMassSetterToolbar(document);
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    (window as any).happyDOM?.setURL(
      `https://123.app.netsuite.com/app/common/search/search.nl?id=42&test=${++testUrlSequence}`,
    );
  });

  it.each(['normal', 'throwing-render'] as const)('renders only finite actual refusal metadata (%s) without audit/row IO', async mode => {
    document.body.innerHTML = '<form id="returnfields_form"><table id="returnfields_splits"><tbody>' + Array.from({ length: 18 }, (_, index) =>
      `<tr id="returnfields_row_${index + 1}" data-line-number="${index + 1}" data-line-id="00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}"><td data-field-name="rffield">Field ${index + 1}</td><td data-field-name="rfsummary"></td></tr>`).join('') + '</tbody></table></form>';
    const original = document.querySelector('table')!.outerHTML, begin = vi.fn(), rowIO = summaryBrowserMock.runtime.sendMessage.mock.calls.length;
    const prepare = vi.fn((report?: (category: 'finder-visible') => void) => { report?.('finder-visible'); return false; });
    const participant = registerOwnedAppearance(document, { kind: 'finder', prepare, isCurrent: () => true, resume: vi.fn() });
    const toolbar = mountSummaryMassSetterToolbar(document, { begin })!;
    const setter = toolbar.setAttribute.bind(toolbar);
    const setterSpy = mode === 'throwing-render' ? vi.spyOn(toolbar, 'setAttribute').mockImplementation((name, value) => {
      if (name.startsWith('data-nsp-summary-appearance-')) throw Error('render failed'); setter(name, value);
    }) : undefined;
    try {
      toolbar.querySelector<HTMLSelectElement>('select')!.value = 'GROUP';
      toolbar.querySelector<HTMLButtonElement>('button')!.click();
      await vi.waitFor(() => expect(toolbar.getAttribute('data-nsp-summary-capture-reason')).toBe('appearance-blocked'));
      if (mode === 'normal') {
        expect(toolbar.getAttribute('data-nsp-summary-appearance-stage')).toBe('acquire');
        expect(toolbar.getAttribute('data-nsp-summary-appearance-participant')).toBe('finder');
        expect(toolbar.getAttribute('data-nsp-summary-appearance-category')).toBe('finder-visible');
        expect(toolbar.getAttribute('data-nsp-summary-appearance-budget')).toBe('none');
      }
      expect(toolbar.getAttribute('data-nsp-summary-audit-ack')).toBe('not-observed');
      expect(toolbar.getAttribute('data-nsp-summary-row-request')).toBe('not-called');
      expect(prepare).toHaveBeenCalledTimes(1); expect(begin).not.toHaveBeenCalled(); expect(summaryBrowserMock.runtime.sendMessage).toHaveBeenCalledTimes(rowIO);
      expect(document.querySelector('table')!.outerHTML).toBe(original);
      if (mode === 'normal') {
        toolbar.querySelector('select')!.dispatchEvent(new Event('change'));
        expect(toolbar.getAttribute('data-nsp-summary-appearance-stage')).toBe('none');
        expect(toolbar.getAttribute('data-nsp-summary-appearance-category')).toBe('none');
      }
    } finally { setterSpy?.mockRestore(); cleanupSummaryMassSetterToolbar(document); participant.dispose(); }
  });

  it.each(['bootstrap', 'visible-palette'] as const)('attributes the actual Finder %s owner without re-running it', async mode => {
    const scope = new LifecycleScope(), controller = new AbortController(), diagnostic = vi.fn();
    if (mode === 'visible-palette') document.body.innerHTML = '<form id="returnfields_form"><table id="returnfields_splits"></table></form>';
    mountSavedSearchFieldFinderLauncher({ url: location.href, scope });
    if (mode === 'visible-palette') {
      const palette = document.createElement('div'); palette.setAttribute('data-nsp-field-finder-palette', '1');
      palette.style.display = 'none'; document.body.append(palette); // prepare uses hidden, not CSS visibility.
    }
    const reserved = reserveOwnedAppearance(document, controller.signal, diagnostic); if (!reserved.ok) throw Error('reservation');
    try {
      expect(reserved.reservation.acquire()).toEqual({ ok: false, reason: 'blocked' });
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith({ stage: 'acquire', participant: 'finder',
        category: mode === 'bootstrap' ? 'results-not-ready' : 'finder-visible', budget: 'none' });
    } finally { reserved.reservation.release(); controller.abort(); await scope.dispose(); resetObserverBus(); }
  });

  it('detects Saved Search edit and creation pages', () => {
    expect(savedSearchSummaryMassSetterManifest.defaultEnabled).toBe(false);
    expect(savedSearchSummaryMassSetterManifest.riskLevel).toBe('write');
    expect(savedSearchSummaryMassSetterManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(savedSearchSummaryMassSetterManifest.requiredUiCapabilities).toEqual([
      'content-document',
    ]);
    expect(isSavedSearchEditPage('https://123.app.netsuite.com/app/common/search/search.nl?id=42')).toBe(true);
    expect(isSavedSearchEditPage('https://123.app.netsuite.com/app/common/search/searchresults.nl')).toBe(false);
    expect(isSavedSearchEditPage('https://123.app.netsuite.com/app/accounting/transactions/salesord.nl')).toBe(false);
  });

  it('builds a scoped high-risk audit payload', () => {
    const audit = buildSummaryMassSetterAuditInput(
      'SUM',
      [{ id: 'summarytype_1', value: '' }],
      window.location.href,
      'Administrator',
    );
    expect(audit.operation).toBe('savedSearchSummaryApply');
    expect(audit.riskLevel).toBe('write');
    expect(audit.safeguards.payload.hash).toMatch(/^sha256:[a-f0-9]{64}$/);
  });

  it('provides all standard NetSuite summary types', () => {
    const values = SUMMARY_OPTIONS.map((o) => o.value);
    expect(values).toContain('GROUP');
    expect(values).toContain('SUM');
    expect(values).toContain('COUNT');
    expect(values).toContain('AVG');
    expect(values).toContain('MIN');
    expect(values).toContain('MAX');
  });

  it('applies selected summary type across all column rows', () => {
    const selects = mountSelectRows(3);

    const updated = applySummaryTypeToAllRows('SUM', document);
    expect(updated).toBe(3);

    selects.forEach((s) => expect(s.value).toBe('SUM'));
  });

  it('mounts toolbar and handles an audited batch application via click', async () => {
    const [s1] = mountSelectRows(1);

    const intent = { id: 'audit-1' } as never;
    const begin = vi.fn().mockResolvedValue(intent);
    const complete = vi.fn().mockResolvedValue(intent);
    const toolbar = mountSummaryMassSetterToolbar(document, { begin, complete, role: 'Administrator' });
    expect(toolbar).not.toBeNull();
    expect(document.querySelector('[data-testid="summary-mass-toolbar"]')).not.toBeNull();

    const selectEl = document.querySelector('[data-testid="summary-mass-select"]') as HTMLSelectElement;
    selectEl.value = 'GROUP';

    const applyBtn = document.querySelector('[data-testid="summary-mass-apply-btn"]') as HTMLButtonElement;
    applyBtn.click();

    await vi.waitFor(() => expect(s1.value).toBe('GROUP'));
    expect(begin).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledWith(intent, expect.objectContaining({ status: 'success' }));
    expect(document.querySelector('[data-testid="summary-mass-status"]')?.textContent).toContain('1 visible row(s)');

    cleanupSummaryMassSetterToolbar(document);
    expect(document.querySelector('[data-testid="summary-mass-toolbar"]')).toBeNull();
  });

  it('fails closed without changing fields when the audit intent cannot be stored', async () => {
    const [select] = mountSelectRows(1);

    const result = await runAuditedSummaryApply('SUM', document, window.location.href, {
      begin: vi.fn().mockRejectedValue(new Error('storage unavailable')),
      role: 'Administrator',
    });

    expect(result.ok).toBe(false);
    expect(select.value).toBe('');
  });

  it('blocks the batch if visible summary controls change after the audit intent', async () => {
    const [select] = mountSelectRows(1);

    const intent = { id: 'audit-stale-controls' } as never;
    const begin = vi.fn().mockImplementation(async () => {
      select.value = 'GROUP';
      return intent;
    });
    const complete = vi.fn().mockResolvedValue(intent);

    const result = await runAuditedSummaryApply('SUM', document, window.location.href, {
      begin,
      complete,
      role: 'Administrator',
    });

    expect(result).toEqual({
      count: 0,
      ok: false,
      error: 'Visible summary fields changed before application.',
    });
    expect(select.value).toBe('GROUP');
    expect(complete).toHaveBeenCalledWith(intent, expect.objectContaining({ status: 'blocked' }));
  });

  it('mounts in the embedded Classic content document while using the authoritative route', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = SELECT_FIXTURE;
    const context = {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://123.app.netsuite.com/app/common/search/search.nl?id=42',
    };

    entry.onPageLoad?.(context);

    expect(contentDocument.querySelector('[data-testid="summary-mass-toolbar"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="summary-mass-toolbar"]')).toBeNull();
    entry.onDisable?.(context);
    expect(contentDocument.querySelector('[data-testid="summary-mass-toolbar"]')).toBeNull();
  });

  it.each(['route', 'replace', 'order', 'owner'] as const)('blocks the actual summary controls after an audit wait invalidates %s', async kind => {
    const [first] = mountSelectRows();
    const changes = vi.fn(); document.body.addEventListener('change', changes);
    let release!: (intent: Awaited<ReturnType<typeof import('../src/core/storage/write-power-mode').beginHighRiskAction>>) => void;
    let current = true;
    const complete = vi.fn().mockResolvedValue(undefined);
    const pending = runAuditedSummaryApply('SUM', document, location.href, {
      begin: vi.fn(() => new Promise<Awaited<ReturnType<typeof import('../src/core/storage/write-power-mode').beginHighRiskAction>>>(resolve => { release = resolve; })), complete,
    }, () => current);
    if (kind === 'route') (window as any).happyDOM.setURL(location.href.replace('id=42', 'id=43'));
    if (kind === 'replace') first.replaceWith(first.cloneNode(true));
    if (kind === 'order') first.closest('tbody')!.append(first.closest('tr')!);
    if (kind === 'owner') current = false;
    release({ id: 'held' } as Awaited<ReturnType<typeof import('../src/core/storage/write-power-mode').beginHighRiskAction>>);
    expect(await pending).toMatchObject({ ok: false, count: 0 });
    expect(changes).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
  });

  it('supports only the explicit Results SELECT compatibility fixture', () => {
    mountSelectRows(1);
    expect(applySummaryTypeToAllRows('SUM', document)).toBe(1);
    expect(document.querySelector<HTMLSelectElement>('select[id*="summary"], select[name*="summary"]')?.value)
      .toBe('SUM');
  });

  it.each(['empty', 'custom-input', 'ambiguous-form', 'ambiguous-row'] as const)('refuses %s before audit and disables Apply with an explanation', async kind => {
    const [select] = mountSelectRows(1);
    if (kind === 'empty') select.remove();
    if (kind === 'custom-input') select.outerHTML = '<input id="inpt_rfsummary_15" name="inpt_rfsummary" value="Group">';
    if (kind === 'ambiguous-form') document.body.insertAdjacentHTML('beforeend', '<form id="returnfields_form"></form>');
    if (kind === 'ambiguous-row') select.parentElement!.append(select.cloneNode(true));
    const begin = vi.fn();
    const result = await runAuditedSummaryApply('GROUP', document, location.href, { begin });
    expect(result).toMatchObject({ ok: false, count: 0 });
    expect(result.error).toBeTruthy();
    expect(begin).not.toHaveBeenCalled();
    mountSummaryMassSetterToolbar(document, { begin });
    expect(document.querySelector<HTMLButtonElement>('[data-testid="summary-mass-apply-btn"]')?.disabled).toBe(true);
    expect(document.querySelector('[data-testid="summary-mass-status"]')?.textContent).toBeTruthy();
    expect(applySummaryTypeToAllRows('GROUP', document)).toBe(0);
  });

  it.each(['hidden', 'ancestor-hidden', 'css-hidden', 'collapsed', 'disabled', 'fieldset-disabled', 'aria-disabled', 'foreign-form', 'criteria', 'owned', 'outside-results'] as const)('excludes %s controls from both capture and mutation', async kind => {
    const [valid, excluded] = mountSelectRows();
    const row = excluded.closest('tr')!;
    if (kind === 'hidden') excluded.hidden = true;
    if (kind === 'ancestor-hidden') row.hidden = true;
    if (kind === 'css-hidden') { document.head.innerHTML = '<style>.summary-hidden { display:none; }</style>'; row.className = 'summary-hidden'; }
    if (kind === 'collapsed') row.style.visibility = 'collapse';
    if (kind === 'disabled') excluded.disabled = true;
    if (kind === 'fieldset-disabled') { const fieldset = document.createElement('fieldset'); fieldset.disabled = true; excluded.replaceWith(fieldset); fieldset.append(excluded); }
    if (kind === 'aria-disabled') row.setAttribute('aria-disabled', 'true');
    if (kind === 'foreign-form') { document.body.insertAdjacentHTML('beforeend', '<form id="criteria_form"></form>'); excluded.setAttribute('form', 'criteria_form'); }
    if (kind === 'criteria') document.body.append(row);
    if (kind === 'owned') row.id = 'nsp-other-module-row';
    if (kind === 'outside-results') document.querySelector('form')!.append(row);
    const begin = vi.fn().mockResolvedValue({ id: 'select-audit' });
    const complete = vi.fn().mockResolvedValue(undefined);
    const result = await runAuditedSummaryApply('GROUP', document, location.href, { begin, complete });
    expect(result).toMatchObject({ ok: true, count: 1 });
    expect(valid.value).toBe('GROUP');
    expect(excluded.value).toBe('');
    expect(begin).toHaveBeenCalledWith(expect.objectContaining({ target: 'visible-summary-fields:1' }));
  });

  it.each(['hidden', 'disabled', 'form', 'row', 'identity', 'options', 'owner-replaced', 'container-replaced'] as const)('blocks %s changes during the audit wait', async kind => {
    const [first, second] = mountSelectRows();
    const begin = vi.fn().mockImplementation(async () => {
      if (kind === 'hidden') second.hidden = true;
      if (kind === 'disabled') second.disabled = true;
      if (kind === 'form') { const form = document.createElement('form'); form.id = 'foreign-form'; document.body.append(form); second.setAttribute('form', form.id); }
      if (kind === 'row') first.closest('td')!.append(second);
      if (kind === 'identity') second.name = 'returnfields_summarytype_99';
      if (kind === 'options') second.options[1].value = 'COUNT';
      if (kind === 'owner-replaced') { const form = document.querySelector('form')!; const replacement = form.cloneNode(false) as Element; form.replaceWith(replacement); replacement.append(...form.childNodes); }
      if (kind === 'container-replaced') { const container = document.getElementById('returnfields_splits')!; const replacement = container.cloneNode(false) as Element; container.replaceWith(replacement); replacement.append(...container.childNodes); }
      return { id: 'stale-audit' };
    });
    const result = await runAuditedSummaryApply('GROUP', document, location.href, { begin, complete: vi.fn().mockResolvedValue(undefined) });
    expect(result).toMatchObject({ ok: false, count: 0 });
    expect(first.value).toBe('');
    expect(second.value).toBe('');
  });

  it('stops after native input moves the next control to another Results row', async () => {
    const [first, second] = mountSelectRows();
    const changes = vi.fn();
    first.addEventListener('input', () => first.closest('td')!.append(second));
    second.addEventListener('change', changes);
    const result = await runAuditedSummaryApply('GROUP', document, location.href, { begin: vi.fn().mockResolvedValue({ id: 'input-change' }), complete: vi.fn().mockResolvedValue(undefined) });
    expect(result).toMatchObject({ ok: false, count: 1 });
    expect(first.value).toBe('GROUP');
    expect(second.value).toBe('');
    expect(changes).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLInputElement>('#rfformula')!.value).toBe('{amount}');
    expect(document.querySelector<HTMLInputElement>('#rffield')!.value).toBe('amount');
  });

  it('revalidates row identity after audit completion before reporting success', async () => {
    const [first] = mountSelectRows(1);
    const result = await runAuditedSummaryApply('GROUP', document, location.href, {
      begin: vi.fn().mockResolvedValue({ id: 'completion-change' }),
      complete: vi.fn().mockImplementation(async () => { const row = first.closest('tr')!; const replacement = row.cloneNode(false) as Element; row.replaceWith(replacement); replacement.append(...row.childNodes); }),
    });
    expect(result).toMatchObject({ ok: false, count: 1 });
  });

  it('does not report Applied 0 when eligible rows already have the chosen value', async () => {
    mountSelectRows(1);
    mountSummaryMassSetterToolbar(document, { begin: vi.fn().mockResolvedValue({ id: 'unchanged' }), complete: vi.fn().mockResolvedValue(undefined) });
    document.querySelector<HTMLButtonElement>('[data-testid="summary-mass-apply-btn"]')!.click();
    await vi.waitFor(() => expect(document.querySelector('[data-testid="summary-mass-status"]')?.textContent).not.toBe(''));
    expect(document.querySelector('[data-testid="summary-mass-status"]')?.textContent).not.toContain('Applied to 0');
  });

  it.each(['body-select', 'missing-owner', 'missing-option', 'disabled-option', 'duplicate-container'] as const)('refuses the %s state before auditing', async kind => {
    const [select] = mountSelectRows(1);
    if (kind === 'body-select') document.body.append(select);
    if (kind === 'missing-owner') document.querySelector('form')!.id = 'unrelated';
    if (kind === 'missing-option') select.querySelector('option[value="GROUP"]')!.remove();
    if (kind === 'disabled-option') select.querySelector<HTMLOptionElement>('option[value="GROUP"]')!.disabled = true;
    if (kind === 'duplicate-container') document.querySelector('form')!.insertAdjacentHTML('beforeend', '<div id="returnfields_splits"></div>');
    const begin = vi.fn();
    expect(await runAuditedSummaryApply('GROUP', document, location.href, { begin })).toMatchObject({ ok: false, count: 0 });
    expect(begin).not.toHaveBeenCalled();
    expect(select.value).toBe('');
  });

  it('disables Apply when the live native controls become unsupported and owns observer cleanup', async () => {
    const [select] = mountSelectRows(1);
    const initialSubscriptions = getObserverBusDiagnostics().activeSubscriptions;
    mountSummaryMassSetterToolbar(document);
    const button = document.querySelector<HTMLButtonElement>('[data-testid="summary-mass-apply-btn"]')!;
    expect(button.disabled).toBe(false);
    select.outerHTML = '<input id="inpt_rfsummary_15" name="inpt_rfsummary" value="Group">';
    await vi.waitFor(() => expect(button.disabled).toBe(true));
    expect(document.querySelector('[data-testid="summary-mass-status"]')!.textContent).toContain('not supported');
    cleanupSummaryMassSetterToolbar(document);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(initialSubscriptions);
  });

  it('enables Apply only after supported Results SELECT controls mount late', async () => {
    const [select] = mountSelectRows(1);
    const cell = select.parentElement!;
    select.remove();
    mountSummaryMassSetterToolbar(document);
    const button = document.querySelector<HTMLButtonElement>('[data-testid="summary-mass-apply-btn"]')!;
    expect(button.disabled).toBe(true);
    cell.append(select);
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(document.querySelector('[data-testid="summary-mass-status"]')!.textContent).toBe('');
  });

  it('keeps Apply busy during audit waits despite availability mutations', async () => {
    const [select] = mountSelectRows(1);
    let release!: (intent: Awaited<ReturnType<typeof import('../src/core/storage/write-power-mode').beginHighRiskAction>>) => void;
    mountSummaryMassSetterToolbar(document, { begin: vi.fn(() => new Promise<Awaited<ReturnType<typeof import('../src/core/storage/write-power-mode').beginHighRiskAction>>>(resolve => { release = resolve; })), complete: vi.fn().mockResolvedValue(undefined) });
    const choice = document.querySelector<HTMLSelectElement>('[data-testid="summary-mass-select"]')!;
    choice.value = 'GROUP';
    const button = document.querySelector<HTMLButtonElement>('[data-testid="summary-mass-apply-btn"]')!;
    button.click();
    select.closest('tr')!.className = 'another-native-class';
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(button.disabled).toBe(true);
    release({ id: 'held' } as never);
    await vi.waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
    expect(select.value).toBe('GROUP');
  });

  it('retains the unavailable explanation after earlier success feedback expires', async () => {
    const [select] = mountSelectRows(1);
    mountSummaryMassSetterToolbar(document, { begin: vi.fn().mockResolvedValue({ id: 'expires' }), complete: vi.fn().mockResolvedValue(undefined) });
    document.querySelector<HTMLSelectElement>('[data-testid="summary-mass-select"]')!.value = 'GROUP';
    const button = document.querySelector<HTMLButtonElement>('[data-testid="summary-mass-apply-btn"]')!;
    button.click();
    await vi.waitFor(() => expect(select.value).toBe('GROUP'));
    select.outerHTML = '<input id="inpt_rfsummary_15" name="inpt_rfsummary" value="Group">';
    await vi.waitFor(() => expect(button.disabled).toBe(true));
    await new Promise(resolve => setTimeout(resolve, 3100));
    expect(button.disabled).toBe(true);
    expect(document.querySelector('[data-testid="summary-mass-status"]')!.textContent).toContain('not supported');
  });

  it('retires a detached toolbar observer without disposing its synchronous replacement or a peer', async () => {
    const [select] = mountSelectRows(1);
    const baseline = getObserverBusDiagnostics().activeSubscriptions;
    const oldScope = new LifecycleScope();
    const peerOutput = document.createElement('output');
    peerOutput.id = 'nsp-summary-peer-output';
    document.body.append(peerOutput);
    const stopPeer = subscribeDomMutations('summary-replacement-test-peer', mutations => {
      if (mutations.some(mutation => mutation.type === 'attributes' && mutation.attributeName === 'disabled')) {
        const text = select.disabled ? 'blocked' : 'ready';
        if (peerOutput.textContent !== text) peerOutput.textContent = text;
      }
    }, document.documentElement, { attributeFilter: ['disabled'] });
    try {
      const first = mountSummaryMassSetterToolbar(document, {}, location.href, { scope: oldScope, url: location.href })!;
      first.remove();
      // No await: A's observer delivery is still queued when B takes ownership.
      const replacement = mountSummaryMassSetterToolbar(document)!;
      select.disabled = true;
      await vi.waitFor(() => expect(peerOutput.textContent).toBe('blocked'));
      expect(first.isConnected).toBe(false);
      expect(replacement.isConnected).toBe(true);
      expect(document.querySelector('[data-testid="summary-mass-toolbar"]')).toBe(replacement);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baseline + 2);

      await oldScope.dispose();
      expect(replacement.isConnected).toBe(true);
      select.disabled = false;
      const apply = replacement.querySelector<HTMLButtonElement>('[data-testid="summary-mass-apply-btn"]')!;
      await vi.waitFor(() => {
        expect(apply.disabled).toBe(false);
        expect(peerOutput.textContent).toBe('ready');
      });
      cleanupSummaryMassSetterToolbar(document);
      expect(peerOutput.isConnected).toBe(true);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baseline + 1);
      stopPeer();
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baseline);
    } finally {
      await oldScope.dispose();
      cleanupSummaryMassSetterToolbar(document);
      stopPeer();
      // Isolate a failing lifecycle regression even when its old subscription
      // has become unreachable through the production owner's WeakMap.
      resetObserverBus();
    }
  });
});
