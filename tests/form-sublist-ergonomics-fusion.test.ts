// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import formSublistErgonomics, {
  buildFormErgonomicsCss,
  FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE,
  mutationMayAffectFirstVisibleColumn,
} from '../src/modules/fixed-sublist-headers/module.entry';
import { fixedSublistHeadersManifest } from '../src/modules/fixed-sublist-headers/module.manifest';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { SUBLIST_PAINT_SAMPLING_ATTRIBUTE } from '../src/modules/fixed-sublist-headers/sublist-surfaces';

const NETSUITE_URL = 'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';

describe('Form & Sublist Ergonomics upward fusion', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(NETSUITE_URL);
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    delete document.body.dataset.pageTheme;
  });
  afterEach(() => { vi.restoreAllMocks(); resetObserverBus(); });

  it.each([
    [null, 'scope'], ['native', 'scope'],
    [null, 'disable'], ['native', 'disable'],
    [null, 'replacement'], ['native', 'replacement'],
  ] as const)('retains sampling restoration %s through two native restore faults until %s cleanup', async (baseline, terminal) => {
    const body = document.body;
    body.removeAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE);
    body.removeAttribute('data-nsp-fixed-sublist-headers');
    body.innerHTML = '<table class="uir-machine-table" style="background-color:#fff"><thead><tr><th>Header</th></tr></thead><tbody><tr><td>Native</td></tr></tbody></table>';
    if (baseline !== null) body.setAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE, baseline);
    const scope = new LifecycleScope();
    const context = { url: NETSUITE_URL, ...(terminal === 'disable' ? {} : { scope }), uiAdapter: resolveNetSuiteUiAdapter(document), settings: { freezeFirstColumn: true } };
    const set = body.setAttribute.bind(body), remove = body.removeAttribute.bind(body);
    let initialFault = false, restoreFaults = 0;
    const setter = vi.spyOn(body, 'setAttribute').mockImplementation((name, value) => {
      if (name === SUBLIST_PAINT_SAMPLING_ATTRIBUTE && value === baseline && initialFault && restoreFaults < 2) { restoreFaults++; throw new Error('synthetic restoration before mutation'); }
      set(name, value);
      if (name === SUBLIST_PAINT_SAMPLING_ATTRIBUTE && value === '' && !initialFault) { initialFault = true; throw new Error('synthetic sampling after mutation'); }
    });
    const remover = vi.spyOn(body, 'removeAttribute').mockImplementation(name => {
      if (baseline === null && name === SUBLIST_PAINT_SAMPLING_ATTRIBUTE && restoreFaults < 2) { restoreFaults++; throw new Error('synthetic restoration before mutation'); }
      remove(name);
    });
    try {
      await expect(Promise.resolve().then(() => formSublistErgonomics.onPageLoad?.(context))).rejects.toThrow();
      expect(restoreFaults).toBe(2);
      expect(body.getAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE)).toBe('');
      expect(body.querySelector(`[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}]`)).toBeNull();
      expect(document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')).toBeNull();
      setter.mockRestore(); remover.mockRestore();
      let replacement: HTMLElement | undefined;
      if (terminal === 'replacement') {
        replacement = document.createElement('body'); replacement.setAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE, 'new-document-owner'); body.replaceWith(replacement);
      }
      if (terminal === 'disable') await formSublistErgonomics.onDisable?.(context); else await scope.dispose();
      expect(body.getAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE)).toBe(baseline);
      if (replacement) expect(replacement.getAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE)).toBe('new-document-owner');
      await formSublistErgonomics.onDisable?.(context);
      expect(body.getAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE)).toBe(baseline);
    } finally {
      setter.mockRestore(); remover.mockRestore(); await scope.dispose(); await formSublistErgonomics.onDisable?.(context);
      document.body.removeAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE); body.removeAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE);
    }
  });

  it.each([SUBLIST_PAINT_SAMPLING_ATTRIBUTE, 'data-nsp-fixed-sublist-headers'])('cedes a foreign %s after an actual setter mutation/fault', async attribute => {
    document.body.removeAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE); document.body.removeAttribute('data-nsp-fixed-sublist-headers');
    document.body.innerHTML = '<table class="uir-machine-table"><thead><tr><th>Native</th></tr></thead></table>';
    const body = document.body, set = body.setAttribute.bind(body), scope = new LifecycleScope();
    const context = { url: NETSUITE_URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document), settings: { freezeFirstColumn: true } };
    set('data-nsp-other-owner', 'survivor');
    const setter = vi.spyOn(body, 'setAttribute').mockImplementation((name, value) => {
      set(name, value);
      if (name === attribute && value === '') { set(name, 'foreign'); throw new Error('synthetic foreign cession fault'); }
    });
    try {
      await expect(Promise.resolve().then(() => formSublistErgonomics.onPageLoad?.(context))).rejects.toThrow();
      expect(body.getAttribute(attribute)).toBe('foreign');
      await scope.dispose(); await formSublistErgonomics.onDisable?.(context);
      expect(body.getAttribute(attribute)).toBe('foreign'); expect(body.getAttribute('data-nsp-other-owner')).toBe('survivor');
    } finally {
      setter.mockRestore(); await scope.dispose(); await formSublistErgonomics.onDisable?.(context);
      body.removeAttribute(attribute); body.removeAttribute('data-nsp-other-owner');
    }
  });

  it.each([
    [SUBLIST_PAINT_SAMPLING_ATTRIBUTE, null],
    [SUBLIST_PAINT_SAMPLING_ATTRIBUTE, 'native-sampling'],
    ['data-nsp-fixed-sublist-headers', null],
    ['data-nsp-fixed-sublist-headers', 'native-body'],
  ] as const)('restores exact %s baseline %s when the real body setter applies then throws', async (attribute, baseline) => {
    document.body.removeAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE);
    document.body.removeAttribute('data-nsp-fixed-sublist-headers');
    document.body.innerHTML = '<table class="uir-machine-table" style="background-color:#fff"><thead><tr><th>Header</th></tr></thead><tbody><tr><td><input value="native"></td></tr></tbody></table>';
    const body = document.body, input = document.querySelector('input')!;
    if (baseline !== null) body.setAttribute(attribute, baseline);
    input.focus(); input.setSelectionRange(1, 3);
    const scope = new LifecycleScope(), context = { url: NETSUITE_URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document), settings: { freezeFirstColumn: true } };
    const set = body.setAttribute.bind(body); let faultObserved = false;
    const setter = vi.spyOn(body, 'setAttribute').mockImplementation((name, value) => {
      set(name, value);
      if (!faultObserved && name === attribute && value === '') { faultObserved = true; throw new Error('synthetic after-mutation body setter'); }
    });
    try {
      await expect(Promise.resolve().then(() => formSublistErgonomics.onPageLoad?.(context))).rejects.toThrow('synthetic after-mutation body setter');
      expect(faultObserved).toBe(true);
      expect(body.getAttribute(attribute)).toBe(baseline);
      expect(document.querySelector(`[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}]`)).toBeNull();
      expect(document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')).toBeNull();
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
      expect(input.value).toBe('native'); expect(document.activeElement).toBe(input);
      expect([input.selectionStart, input.selectionEnd]).toEqual([1, 3]);
      await scope.dispose(); await formSublistErgonomics.onDisable?.(context);
      expect(body.getAttribute(attribute)).toBe(baseline);
      setter.mockRestore();
      const healthy = new LifecycleScope();
      await formSublistErgonomics.onPageLoad?.({ ...context, scope: healthy });
      expect(document.querySelector(`[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}]`)).toBeTruthy();
      await healthy.dispose(); await formSublistErgonomics.onDisable?.({ ...context, scope: healthy });
      expect(body.getAttribute(attribute)).toBe(baseline);
    } finally {
      setter.mockRestore(); await scope.dispose(); await formSublistErgonomics.onDisable?.(context);
      body.removeAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE); body.removeAttribute('data-nsp-fixed-sublist-headers');
    }
  });

  it('rolls back the real mount when a later native visibility getter throws', async () => {
    document.body.innerHTML = '<table class="uir-machine-table" style="background-color:#fff"><thead><tr><th>Header</th></tr></thead><tbody><tr><td id="first">First</td></tr><tr><td id="fault">Later</td></tr></tbody></table>';
    const scope = new LifecycleScope();
    const context = { url: NETSUITE_URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document), settings: { freezeFirstColumn: true } };
    const native = window.getComputedStyle.bind(window);
    let earlierMarkerObserved = false;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      if ((element as HTMLElement).id === 'fault') {
        earlierMarkerObserved = document.getElementById('first')!.hasAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE);
        throw new Error('synthetic native visibility fault');
      }
      return native(element, pseudo);
    });
    try {
      await expect(Promise.resolve().then(() => formSublistErgonomics.onPageLoad?.(context))).rejects.toThrow('synthetic native visibility fault');
      expect(earlierMarkerObserved).toBe(true);
      const clean = () => {
        expect(document.querySelector(`[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}]`)).toBeNull();
        expect(document.querySelector('[data-nsp-fixed-sublist-headers]')).toBeNull();
        expect(document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')).toBeNull();
        expect(document.querySelector('[data-nsp-fixed-sublist-paint-sampling]')).toBeNull();
        expect(document.querySelector('[style*="--nsp-fixed-sublist-surface"],[style*="isolation"]')).toBeNull();
        expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
      };
      clean(); await scope.dispose(); clean(); await formSublistErgonomics.onDisable?.(context); clean();
    } finally { await scope.dispose(); await formSublistErgonomics.onDisable?.(context); }
  });

  it('rolls back surfaces, observers and earlier listeners when native listener setup throws after registration', async () => {
    document.body.innerHTML = '<table class="uir-machine-table" style="background-color:#fff; isolation:auto !important"><thead><tr><th>Header</th></tr></thead><tbody><tr><td><input value="native"></td></tr></tbody></table>';
    const table = document.querySelector('table')!;
    const input = document.querySelector('input')!;
    input.focus(); input.setSelectionRange(1, 3);
    const scope = new LifecycleScope();
    const context = { url: NETSUITE_URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document), settings: { freezeFirstColumn: true } };
    const add = document.addEventListener.bind(document);
    const remove = vi.spyOn(document, 'removeEventListener');
    const registrations: string[] = [];
    vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
      add(type, listener, options);
      if (type === 'pointerover' || type === 'pointerout') registrations.push(type);
      if (type === 'pointerout') throw new Error('synthetic native listener setup fault');
    });
    try {
      await expect(Promise.resolve().then(() => formSublistErgonomics.onPageLoad?.(context))).rejects.toThrow('synthetic native listener setup fault');
      expect(registrations).toEqual(['pointerover', 'pointerout']);
      for (const type of registrations) expect(remove.mock.calls.some(call => call[0] === type)).toBe(true);
      expect(document.querySelector(`[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}]`)).toBeNull();
      expect(document.querySelector('[data-nsp-fixed-sublist-headers]')).toBeNull();
      expect(document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')).toBeNull();
      expect(document.querySelector('[style*="--nsp-fixed-sublist-surface"]')).toBeNull();
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
      expect(table.style.getPropertyValue('isolation')).toBe('auto');
      expect(table.style.getPropertyPriority('isolation')).toBe('important');
      expect(document.activeElement).toBe(input); expect(input.value).toBe('native');
      expect([input.selectionStart, input.selectionEnd]).toEqual([1, 3]);
      await scope.dispose(); await formSublistErgonomics.onDisable?.(context);
      expect(document.querySelector(`[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}]`)).toBeNull();
    } finally { await scope.dispose(); await formSublistErgonomics.onDisable?.(context); }
  });

  it('ports the union of all six legacy ergonomics capabilities', () => {
    const css = buildFormErgonomicsCss({
      colorFieldGroups: true,
      compactDropdownOptions: true,
      compactNavigation: true,
      constrainSublistHeight: true,
      dropdownPixelHeight: 6,
      freezeFirstColumn: true,
      navigationPixelHeight: 27,
      nowrapHeaders: true,
      stickyTabs: true,
      topOffset: 8,
    });

    expect(css).toContain('#div__body > table.uir-table-block.uir_form_tab_container');
    expect(css).toContain('[data-widget="FieldGroup"]');
    expect(css).toContain('td.fgroup_title.uir-field-group');
    expect(css).toContain(`[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}]`);
    expect(css).not.toContain('tr > :first-child');
    expect(css).toContain('max-height: max(240px, calc(100vh - 299px))');
    expect(css).toContain('height: 27px');
    expect(css).toContain('padding: 6px 3px');
    expect(css).toContain('padding-top: 6px');
    expect(css).toContain('tr.uir-machine-headerrow');
    expect(css).toContain('white-space: nowrap');
    expect(css).not.toContain('visibility: hidden');
  });

  it('keeps every sub-capability independent and encodes numeric settings as bounded numbers', () => {
    const navigationOnly = buildFormErgonomicsCss({
      compactNavigation: true,
      navigationPixelHeight: 24,
    });
    expect(navigationOnly).toContain('height: 24px');
    expect(navigationOnly).not.toContain('.dropdownDiv .dropdownNotSelected');
    expect(navigationOnly).not.toContain('[data-widget="FieldGroup"]');
    expect(navigationOnly).not.toContain('white-space: nowrap');
    expect(navigationOnly).not.toContain('max-height: max(240px, calc(100vh - 299px))');

    const hostile = buildFormErgonomicsCss({
      compactNavigation: true,
      navigationPixelHeight: '20px;background:url(javascript:alert(1))' as unknown as number,
      topOffset: '0;position:fixed' as unknown as number,
    });
    expect(hostile).not.toContain('javascript:');
    expect(hostile).not.toContain('0;position');
    expect(hostile).toContain('height: 30px');
    expect(hostile).toContain('top: 0px');
  });

  it('never hides native sublist scrollbar or menu descendants', () => {
    const css = buildFormErgonomicsCss({
      compactDropdownOptions: true,
      compactNavigation: true,
      constrainSublistHeight: true,
      dropdownPixelHeight: 4,
      freezeFirstColumn: true,
      navigationPixelHeight: 26,
    });

    expect(css).not.toMatch(/visibility\s*:\s*hidden/i);
    expect(css).not.toMatch(/display\s*:\s*none/i);
    expect(css).toContain('overflow: auto');
    expect(css).toContain('overflow-y: auto');
    expect(css).toContain('max-height: min(600px, calc(100vh - 16px))');
    expect(css).toContain('padding-top: 4px');
    expect(css).toContain('padding-bottom: 4px');
  });

  it('filters first-visible-column reconciliation to sublist mutations', () => {
    document.body.innerHTML = `
      <main></main>
      <table class="uir-machine-table"><tbody><tr><td>Item</td></tr></tbody></table>
    `;
    const unrelated = document.createElement('div');
    const row = document.querySelector('table tr')!;
    const table = document.querySelector('table')!;

    expect(mutationMayAffectFirstVisibleColumn({
      target: document.body,
      addedNodes: [unrelated],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(false);
    expect(mutationMayAffectFirstVisibleColumn({
      target: row,
      addedNodes: [document.createElement('td')],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(true);
    expect(mutationMayAffectFirstVisibleColumn({
      target: document.body,
      addedNodes: [table],
      removedNodes: [],
    } as unknown as MutationRecord)).toBe(true);
    expect(mutationMayAffectFirstVisibleColumn({
      target: document.body,
      addedNodes: [],
      removedNodes: [table],
    } as unknown as MutationRecord)).toBe(true);
  });

  it('keeps compact density away from native form-layout rows and cells', () => {
    const css = buildFormErgonomicsCss({ compactDensity: true });

    expect(css).toContain('#main_form .uir-field-wrapper');
    expect(css).toContain('#main_form table.uir-machine-table td');
    expect(css).toContain('#main_form table.uir-list-table td');
    expect(css).not.toMatch(/#main_form\s+tr\s*,/);
    expect(css).not.toMatch(/#main_form\s+td\s*,/);
    expect(css).not.toContain('#main_form input');
    expect(css).not.toContain('#main_form select');
    expect(css).not.toContain('[data-field-group] {\n  padding-top');
  });

  it('decorates exactly one Redwood field-group title layer with native colours and spacing', () => {
    const css = buildFormErgonomicsCss({ colorFieldGroups: true });

    expect(css).toContain('body:not([data-page-theme="redwood"]) .uir-field-group-title');
    expect(css).toContain('td.fgroup_title.uir-field-group > .uir-field-group-title');
    expect(css).toContain('background-color: #cddfe4');
    expect(css).toContain('color: #00688c');
    expect(css).toContain('margin: 8px 0 4px');
    expect(css).not.toMatch(/body\[data-page-theme="redwood"\]\s+\.uir-field-group-title,/);
  });

  it('keeps the native Redwood ScrollPanel as the sole scroll owner without disturbing focus', async () => {
    document.body.dataset.pageTheme = 'redwood';
    document.body.innerHTML = `
      <div
        id="native-popover"
        data-widget="Popover"
        data-state="floating"
        data-role="popover"
        aria-modal="false"
        role="dialog"
        style="height: 417px; max-height: 311px; overflow-y: clip"
      >
        <div id="native-scroll-panel" data-widget="ScrollPanel" style="overflow-y: auto">
          <div data-widget="Menu">
            <button id="focused-item" role="menuitem" data-widget="MenuItem">Focused item</button>
          </div>
        </div>
      </div>
      <div
        id="fallback-popover"
        data-widget="Popover"
        data-state="floating"
        data-role="popover"
        aria-modal="false"
        role="dialog"
      ><button role="menuitem" data-widget="MenuItem">Fallback item</button></div>
    `;
    const nativePopover = document.getElementById('native-popover') as HTMLElement;
    const fallbackPopover = document.getElementById('fallback-popover') as HTMLElement;
    const scrollPanel = document.getElementById('native-scroll-panel') as HTMLElement;
    const focusedItem = document.getElementById('focused-item') as HTMLButtonElement;
    scrollPanel.scrollTop = 37;
    focusedItem.focus();
    const scope = new LifecycleScope();

    await formSublistErgonomics.onPageLoad?.({
      scope,
      settings: { compactNavigation: true, navigationPixelHeight: 26 },
      url: NETSUITE_URL,
    });

    const managedContainerSelector = 'body > [data-widget="Popover"][data-state="floating"][data-role="popover"][role="dialog"]:not(:has([data-widget="ScrollPanel"]))';
    expect(nativePopover.matches(managedContainerSelector)).toBe(false);
    expect(fallbackPopover.matches(managedContainerSelector)).toBe(true);
    expect(nativePopover.style.height).toBe('417px');
    expect(nativePopover.style.maxHeight).toBe('311px');
    expect(nativePopover.style.overflowY).toBe('clip');
    expect(scrollPanel.style.overflowY).toBe('auto');
    expect(scrollPanel.scrollTop).toBe(37);
    expect(document.activeElement).toBe(focusedItem);
    const css = document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')?.textContent ?? '';
    expect(css).toContain(':not(:has([data-widget="ScrollPanel"]))');
    expect(css).toContain('height: 26px');

    await scope.dispose();
    expect(document.activeElement).toBe(focusedItem);
    expect(scrollPanel.scrollTop).toBe(37);
  });

  it('publishes only opt-in sub-capabilities in the canonical manifest', () => {
    const settings = Object.fromEntries(
      (fixedSublistHeadersManifest.settings ?? []).map((setting) => [setting.key, setting.defaultValue]),
    );
    expect(fixedSublistHeadersManifest.nameKey).toBe('featureFixedSublistHeadersName');
    expect(settings).toMatchObject({
      colorFieldGroups: false,
      compactDropdownOptions: false,
      compactDensity: false,
      compactNavigation: false,
      constrainSublistHeight: false,
      dropdownPixelHeight: 0,
      freezeFirstColumn: false,
      navigationPixelHeight: 30,
      nowrapHeaders: false,
      stickyTabs: false,
    });
  });

  it('keeps one scoped stylesheet through ten reconciliations and fully cleans up', async () => {
    let scope: LifecycleScope | undefined;
    for (let iteration = 0; iteration < 10; iteration += 1) {
      await scope?.dispose();
      scope = new LifecycleScope();
      await formSublistErgonomics.onPageLoad?.({
        scope,
        settings: {
          compactDropdownOptions: true,
          freezeFirstColumn: true,
          nowrapHeaders: true,
          stickyTabs: true,
        },
        url: NETSUITE_URL,
      });
    }

    expect(document.querySelectorAll('style[data-nsp-native-bridge="fixed-sublist-headers"]')).toHaveLength(1);
    expect(document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')?.textContent).toContain('white-space: nowrap');

    await scope!.dispose();
    expect(document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')).toBeNull();
    expect(document.body.hasAttribute('data-nsp-fixed-sublist-headers')).toBe(false);
  });

  it('marks the first calculated-visible cell per row through mutations and ten lifecycle cycles', async () => {
    document.body.innerHTML = `
      <div class="uir-machine-table-container">
        <table class="uir-machine-table">
          <thead><tr class="uir-machine-headerrow">
            <th id="hidden-header" style="display: none">Hidden</th>
            <th id="visible-header">Visible header</th>
            <th id="fallback-header">Fallback header</th>
          </tr></thead>
          <tbody><tr>
            <td id="hidden-cell" hidden>Hidden</td>
            <td id="visible-cell">Visible cell</td>
            <td id="fallback-cell">Fallback cell</td>
          </tr></tbody>
        </table>
      </div>
    `;
    const markerSelector = `[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}]`;
    let scope: LifecycleScope | undefined;
    for (let iteration = 0; iteration < 10; iteration += 1) {
      await scope?.dispose();
      scope = new LifecycleScope();
      await formSublistErgonomics.onPageLoad?.({
        scope,
        settings: { freezeFirstColumn: true },
        url: NETSUITE_URL,
      });
      expect(document.querySelectorAll(markerSelector)).toHaveLength(2);
      expect(document.getElementById('hidden-header')?.hasAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe(false);
      expect(document.getElementById('hidden-cell')?.hasAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe(false);
      expect(document.getElementById('visible-header')?.getAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe('header');
      expect(document.getElementById('visible-cell')?.getAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe('cell');
    }

    const visibleHeader = document.getElementById('visible-header') as HTMLElement;
    const visibleCell = document.getElementById('visible-cell') as HTMLElement;
    visibleHeader.style.display = 'none';
    visibleCell.setAttribute('aria-hidden', 'true');
    await vi.waitFor(() => {
      expect(document.getElementById('fallback-header')?.getAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe('header');
      expect(document.getElementById('fallback-cell')?.getAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe('cell');
    });
    expect(document.querySelectorAll(markerSelector)).toHaveLength(2);

    visibleHeader.style.display = '';
    visibleCell.removeAttribute('aria-hidden');
    window.dispatchEvent(new Event('resize'));
    await vi.waitFor(() => {
      expect(visibleHeader.getAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe('header');
      expect(visibleCell.getAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe('cell');
    });
    expect(document.querySelectorAll(markerSelector)).toHaveLength(2);

    const table = document.querySelector('table')!;
    table.remove();
    await vi.waitFor(() => {
      expect(visibleHeader.hasAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe(false);
      expect(visibleCell.hasAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe(false);
    });

    await scope!.dispose();
    expect(document.querySelectorAll(markerSelector)).toHaveLength(0);
    expect(document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')).toBeNull();
    document.querySelector('.uir-machine-table-container')?.append(table);
    visibleHeader.style.display = 'none';
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelectorAll(markerSelector)).toHaveLength(0);
  });

  it('mounts styles and first-column markers in the adapter content document', async () => {
    const hostUrl = 'https://123.app.netsuite.com/next/sales-order/42';
    (window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(hostUrl);
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    const contentDocument = frame.contentDocument!;
    contentDocument.body.className = 'uir-classic';
    contentDocument.body.innerHTML = `
      <div class="uir-machine-table-container">
        <table class="uir-machine-table">
          <thead><tr><th id="embedded-header">Item</th><th>Description</th></tr></thead>
          <tbody><tr><td id="embedded-cell">SKU-1</td><td>Widget</td></tr></tbody>
        </table>
      </div>
    `;
    const scope = new LifecycleScope();
    const uiAdapter = resolveNetSuiteUiAdapter(document);

    await formSublistErgonomics.onPageLoad?.({
      scope,
      settings: { freezeFirstColumn: true, nowrapHeaders: true },
      uiAdapter,
      url: hostUrl,
    });

    expect(document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')).toBeNull();
    expect(contentDocument.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')).toBeTruthy();
    expect(contentDocument.getElementById('embedded-header')?.getAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe('header');
    expect(contentDocument.getElementById('embedded-cell')?.getAttribute(FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE)).toBe('cell');

    await scope.dispose();
    expect(contentDocument.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')).toBeNull();
    expect(contentDocument.body.hasAttribute('data-nsp-fixed-sublist-headers')).toBe(false);
    expect(contentDocument.querySelector(`[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}]`)).toBeNull();
  });

  it('does not acquire iframe first-column or surface ownership for a stale host context URL', async () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const content = (document.getElementById('classicIframe') as HTMLIFrameElement).contentDocument!;
    content.body.className = 'uir-classic';
    content.body.innerHTML = '<table class="uir-machine-table" style="background-color:#fff"><thead><tr><th>Header</th></tr></thead><tbody><tr><td>Native</td></tr></tbody></table>';
    const scope = new LifecycleScope();
    const context = { scope, uiAdapter: resolveNetSuiteUiAdapter(document), url: NETSUITE_URL + '&stale=1', settings: { freezeFirstColumn: true } };
    await formSublistErgonomics.onPageLoad?.(context);
    expect(context.url).not.toBe(context.uiAdapter.hostDocument.defaultView!.location.href);
    expect(context.uiAdapter.contentDocument).toBe(content);
    expect(content.querySelector(`[${FORM_ERGONOMICS_FIRST_VISIBLE_ATTRIBUTE}]`)).toBeNull();
    expect(content.querySelector('th[data-nsp-fixed-sublist-headers],td[data-nsp-fixed-sublist-headers]')).toBeNull();
    expect(content.querySelector('[style*="--nsp-fixed-sublist-surface"],[style*="isolation"]')).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    await scope.dispose(); await formSublistErgonomics.onDisable?.(context);
    expect(content.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')).toBeNull();
  });

  it('preserves the legacy list-view exception for sticky form tabs', async () => {
    const scope = new LifecycleScope();
    await formSublistErgonomics.onPageLoad?.({
      scope,
      settings: { stickyTabs: true },
      url: `${NETSUITE_URL}&l=T`,
    });
    const css = document.querySelector('style[data-nsp-native-bridge="fixed-sublist-headers"]')?.textContent ?? '';
    expect(css).not.toContain('#results_tab_div');
    expect(css).toContain('table.uir-machine-table thead th');
    await scope.dispose();
  });

  it('does not inject invasive placement lease badges into sublist table rows', async () => {
    document.body.innerHTML = `
      <div class="uir-machine-table-container">
        <table class="uir-machine-table">
          <thead><tr class="uir-machine-headerrow"><th>#</th></tr></thead>
          <tbody><tr><td>Item</td></tr></tbody>
        </table>
      </div>
    `;
    const scope = new LifecycleScope();
    await formSublistErgonomics.onPageLoad?.({
      scope,
      settings: {},
      url: NETSUITE_URL,
    });

    const injected = document.querySelector('[data-nsp-injected="fixed-sublist-headers"]');
    expect(injected).toBeNull();

    await scope.dispose();

    expect(document.querySelector('[data-nsp-injected="fixed-sublist-headers"]')).toBeNull();
  });
});

