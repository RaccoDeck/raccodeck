// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyFieldHighlights,
  clearFieldHighlights,
  getFieldHighlightProfile,
  findFieldHighlightMatches,
  renderFieldHighlighterPanel,
} from '../src/modules/field-highlighter/module.entry';
import fieldHighlighter from '../src/modules/field-highlighter/module.entry';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';

function loadFixture(name: string): void {
  document.documentElement.innerHTML = readFileSync(join('tests', 'fixtures', name), 'utf8');
}

describe('field highlighter', () => {
  it('highlights and scrolls the exact grossamt cell instead of its tax neighbor or body namesake', () => {
    loadFixture('semantic-field-identity.html');
    const cell = document.querySelector<HTMLElement>('td[data-field-id="grossamt"]')!;
    const tax = document.querySelector<HTMLElement>('td[data-field-id="tax1amt"]')!;
    const body = document.getElementById('grossamt')!;
    const ownScroll = vi.spyOn(cell, 'scrollIntoView').mockImplementation(() => undefined);
    const taxScroll = vi.spyOn(tax, 'scrollIntoView').mockImplementation(() => undefined);
    const bodyScroll = vi.spyOn(body, 'scrollIntoView').mockImplementation(() => undefined);
    expect(findFieldHighlightMatches('grossamt')).toHaveLength(5);
    const panel = document.createElement('section'); document.body.append(panel);
    renderFieldHighlighterPanel(panel);
    const query = panel.querySelector('input')!;
    query.value = 'GROSS_A'; query.dispatchEvent(new Event('input'));
    expect(cell.getAttribute('data-nsp-field-highlight')).toBe('1');
    expect(tax.hasAttribute('data-nsp-field-highlight')).toBe(false);
    expect(body.hasAttribute('data-nsp-field-highlight')).toBe(false);
    panel.querySelector<HTMLButtonElement>('button[aria-label="Go to field grossamt"]')!.click();
    expect(ownScroll).toHaveBeenCalledOnce();
    expect(taxScroll).not.toHaveBeenCalled();
    expect(bodyScroll).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
  afterEach(() => {
    clearFieldHighlights(document);
    document.documentElement.innerHTML = '';
  });

  it('matches visible fields by ID, label, and value', () => {
    loadFixture('netsuite-redwood-record.html');

    expect(findFieldHighlightMatches('entity').map((field) => field.id)).toEqual(['entity']);
    expect(findFieldHighlightMatches('customer').map((field) => field.id)).toEqual(['entity']);
    expect(findFieldHighlightMatches('2/2/2026').map((field) => field.id)).toEqual(['trandate']);
  });

  it('applies and clears reversible highlights', () => {
    loadFixture('netsuite-redwood-record.html');
    const matches = findFieldHighlightMatches('entity');

    applyFieldHighlights(matches);

    expect(document.querySelectorAll('[data-nsp-field-highlight="1"]')).toHaveLength(2);
    expect(matches[0]?.labelElement.style.outline).toContain('rgba');

    clearFieldHighlights(document);

    expect(document.querySelectorAll('[data-nsp-field-highlight="1"]')).toHaveLength(0);
    expect(matches[0]?.labelElement.style.outline).toBe('');
  });

  it.each(['clear', 'dispose', 'disable'] as const)('restores absent native style attributes through actual panel %s', async (release) => {
    loadFixture('netsuite-redwood-record.html');
    const targets = [document.getElementById('entity_fs_lbl')!, document.getElementById('entity')!];
    expect(targets.map((element) => element.getAttribute('style'))).toEqual([null, null]);
    const scope = new LifecycleScope();
    const panel = document.createElement('div'); document.body.append(panel);
    renderFieldHighlighterPanel(panel, { url: location.href, scope });
    const input = panel.querySelector('input')!;
    input.value = 'entity'; input.dispatchEvent(new Event('input'));
    expect(targets.every((element) => element.getAttribute('data-nsp-field-highlight') === '1')).toBe(true);
    if (release === 'clear') Array.from(panel.querySelectorAll('button')).find((button) => button.textContent === 'Clear highlights')!.click();
    if (release === 'dispose') await scope.dispose();
    if (release === 'disable') fieldHighlighter.onDisable?.({ url: location.href });
    expect(targets.map((element) => element.getAttribute('style'))).toEqual([null, null]);
    expect(targets.map((element) => element.getAttribute('data-nsp-field-highlight'))).toEqual([null, null]);
    await scope.dispose();
  });

  it('preserves preexisting empty attributes and recaptures native attribute presence', () => {
    loadFixture('netsuite-redwood-record.html');
    const matches = findFieldHighlightMatches('entity');
    const label = matches[0].labelElement;
    label.setAttribute('style', '');
    label.setAttribute('data-nsp-field-highlight', 'native');
    applyFieldHighlights(matches); clearFieldHighlights(document);
    expect(label.getAttribute('style')).toBe('');
    expect(label.getAttribute('data-nsp-field-highlight')).toBe('native');
    label.removeAttribute('style');
    applyFieldHighlights(matches); clearFieldHighlights(document);
    expect(label.getAttribute('style')).toBe(null);
    label.setAttribute('style', '');
    applyFieldHighlights(matches); clearFieldHighlights(document);
    expect(label.getAttribute('style')).toBe('');
  });

  it.each(['clear-one', 'clear-all', 'empty-attribute', 'remove-attribute', 'replace', 'priority-only', 'add-property', 'replace-marker'] as const)(
    'preserves concurrent native style evidence on %s', (change) => {
      loadFixture('netsuite-redwood-record.html');
      const matches = findFieldHighlightMatches('entity');
      const label = matches[0].labelElement;
      applyFieldHighlights(matches);
      if (change === 'clear-one') label.style.removeProperty('outline');
      if (change === 'clear-all') for (const property of ['outline', 'box-shadow', 'background-color']) label.style.removeProperty(property);
      if (change === 'empty-attribute') label.setAttribute('style', '');
      if (change === 'remove-attribute') label.removeAttribute('style');
      if (change === 'replace') label.style.setProperty('outline', '4px dashed red', 'important');
      if (change === 'priority-only') label.style.setProperty('outline', label.style.getPropertyValue('outline'), 'important');
      if (change === 'add-property') label.style.setProperty('color', 'purple', 'important');
      if (change === 'replace-marker') label.setAttribute('data-nsp-field-highlight', 'peer');
      // CSSOM implementations differ on whether native removal of the last
      // declaration retains an empty attribute. Preserve the native result.
      const nativeClearedAttribute = label.getAttribute('style');
      clearFieldHighlights(document);
      if (change === 'remove-attribute' || change === 'clear-all') expect(label.getAttribute('style')).toBe(nativeClearedAttribute);
      else expect(label.hasAttribute('style')).toBe(true);
      if (['clear-one', 'empty-attribute', 'replace-marker'].includes(change)) expect(label.getAttribute('style')).toBe('');
      if (change === 'replace') {
        expect(label.style.outlineColor).toBe('red');
        expect(label.style.outlineWidth).toBe('4px');
        expect(label.style.getPropertyPriority('outline')).toBe('important');
      }
      if (change === 'priority-only') {
        expect(label.style.outline).not.toBe('');
        expect(label.style.getPropertyPriority('outline')).toBe('important');
      }
      if (change === 'add-property') {
        expect(label.style.color).toBe('purple');
        expect(label.style.getPropertyPriority('color')).toBe('important');
      }
      expect(label.getAttribute('data-nsp-field-highlight')).toBe(change === 'replace-marker' ? 'peer' : null);
      expect(matches[0].valueElement!.getAttribute('style')).toBe(null);
    },
  );

  it('renders a Command Center panel without writing NetSuite values', () => {
    loadFixture('netsuite-classic-record.html');
    const container = document.createElement('div');
    document.body.append(container);
    renderFieldHighlighterPanel(container);
    const input = container.querySelector('input')!;
    input.value = 'customer';
    input.dispatchEvent(new Event('input'));

    expect(container.textContent).toContain('1 visible field');
    expect(container.textContent).toContain('entity');
    expect(container.textContent).toContain('text');
    expect(document.querySelectorAll('[data-nsp-field-highlight="1"]')).toHaveLength(2);
  });

  it('releases one panel owner while preserving another panel in the same document', async () => {
    loadFixture('netsuite-redwood-record.html');
    const scopeA = new LifecycleScope(), scopeB = new LifecycleScope();
    const panelA = document.createElement('div'), panelB = document.createElement('div');
    document.body.append(panelA, panelB);
    for (const [panel, scope, query] of [[panelA, scopeA, 'entity'], [panelB, scopeB, 'trandate']] as const) {
      renderFieldHighlighterPanel(panel, { url: location.href, scope });
      const input = panel.querySelector('input')!;
      input.value = query; input.dispatchEvent(new Event('input'));
    }
    await scopeA.dispose();
    expect(document.getElementById('entity')!.getAttribute('style')).toBe(null);
    expect(document.getElementById('entity_fs_lbl')!.getAttribute('style')).toBe(null);
    expect(document.getElementById('trandate_fs_lbl')!.getAttribute('data-nsp-field-highlight')).toBe('1');
    expect(document.getElementById('trandate_val')!.style.outline).not.toBe('');
    await scopeB.dispose();
    expect(document.getElementById('trandate_fs_lbl')!.getAttribute('style')).toBe(null);
    expect(document.getElementById('trandate_val')!.getAttribute('style')).toBe(null);
  });

  it('supports persistent highlight profile presets through render context settings', () => {
    loadFixture('netsuite-redwood-record.html');
    const matches = findFieldHighlightMatches('entity');

    applyFieldHighlights(matches, getFieldHighlightProfile('success'));

    expect(matches[0]?.labelElement.style.boxShadow).toContain('13, 148, 136');

    const container = document.createElement('div');
    document.body.append(container);
    renderFieldHighlighterPanel(container, {
      settings: { highlightProfile: 'contrast' },
      url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
    });

    expect(container.textContent).toContain('Profile: High contrast');
  });

  it('restores priorities per target, recaptures a new native baseline, and preserves external changes', () => {
    loadFixture('netsuite-redwood-record.html');
    const matches = findFieldHighlightMatches('entity');
    const label = matches[0].labelElement;
    label.style.setProperty('background-color', 'navy', 'important');
    applyFieldHighlights(matches);
    clearFieldHighlights(document);
    expect(label.style.backgroundColor).toBe('navy');
    expect(label.style.getPropertyPriority('background-color')).toBe('important');
    label.style.setProperty('background-color', 'pink', 'important');
    applyFieldHighlights(matches);
    label.style.setProperty('outline', '4px dashed red', 'important');
    const externalOutline = label.style.getPropertyValue('outline');
    clearFieldHighlights(document);
    expect(label.style.backgroundColor).toBe('pink');
    expect(label.style.getPropertyPriority('background-color')).toBe('important');
    expect(label.style.outline).toBe(externalOutline);
    expect(label.style.getPropertyPriority('outline')).toBe('important');
  });

  it('searches the real adapter iframe and clears its styles without touching sibling documents', async () => {
    document.body.innerHTML = '<div data-page-theme="next"></div><iframe id="classicIframe"></iframe><span id="sibling" data-nsp-field-highlight="1" style="background-color:pink">Other owner</span>';
    const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
    const content = frame.contentDocument!;
    Object.defineProperty(content, 'location', { configurable: true, value: new URL('https://123456.app.netsuite.com/app/common/entity/custjob.nl?id=1') });
    content.body.className = 'uir-classic';
    content.body.innerHTML = '<form id="main_form"><span id="entity_fs_lbl">Customer</span><input id="entity" value="Synthetic customer"></form>';
    const adapter = resolveNetSuiteUiAdapter(document);
    expect(adapter.contentDocument).toBe(content);
    const scope = new LifecycleScope();
    const container = document.createElement('div');
    document.body.append(container);
    renderFieldHighlighterPanel(container, { url: 'https://123456.app.netsuite.com/next/home', uiAdapter: adapter, scope });
    const query = container.querySelector('input')!;
    query.value = 'entity';
    query.dispatchEvent(new Event('input'));
    expect(content.querySelectorAll('[data-nsp-field-highlight="1"]')).toHaveLength(2);
    await scope.dispose();
    expect(content.querySelectorAll('[data-nsp-field-highlight="1"]')).toHaveLength(0);
    expect(content.getElementById('entity_fs_lbl')!.getAttribute('style')).toBe(null);
    expect(content.getElementById('entity')!.getAttribute('style')).toBe(null);
    expect(document.getElementById('sibling')?.style.backgroundColor).toBe('pink');
    expect(document.getElementById('sibling')?.getAttribute('data-nsp-field-highlight')).toBe('1');
    fieldHighlighter.onDisable?.({ url: location.href });
  });

  it('cleans replaced iframe A without erasing the new panel and highlights in B', async () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
    const fill = (frame: HTMLIFrameElement, id: number) => {
      const doc = frame.contentDocument!;
      Object.defineProperty(doc, 'location', { configurable: true, value: new URL('https://123456.app.netsuite.com/app/common/entity/custjob.nl?id=' + String(id)) });
      doc.body.className = 'uir-classic';
      doc.body.innerHTML = '<form id="main_form"><span id="entity_fs_lbl">Customer</span><input id="entity" value="Synthetic"></form>';
      return doc;
    };
    const frameA = document.querySelector<HTMLIFrameElement>('iframe')!;
    const docA = fill(frameA, 1);
    const adapter = resolveNetSuiteUiAdapter(document);
    const scopeA = new LifecycleScope();
    const panelA = document.createElement('div'); document.body.append(panelA);
    renderFieldHighlighterPanel(panelA, { url: 'https://123456.app.netsuite.com/next/home', uiAdapter: adapter, scope: scopeA });
    const inputA = panelA.querySelector('input')!;
    inputA.value = 'entity'; inputA.dispatchEvent(new Event('input'));
    expect(docA.querySelectorAll('[data-nsp-field-highlight]')).toHaveLength(2);
    const targetsA = [docA.getElementById('entity_fs_lbl')!, docA.getElementById('entity')!];
    const frameB = document.createElement('iframe'); frameB.id = 'classicIframe'; frameA.replaceWith(frameB);
    const docB = fill(frameB, 2);
    expect(adapter.contentDocument).toBe(docB);
    const scopeB = new LifecycleScope();
    const panelB = document.createElement('div'); document.body.append(panelB);
    renderFieldHighlighterPanel(panelB, { url: 'https://123456.app.netsuite.com/next/home', uiAdapter: adapter, scope: scopeB });
    const inputB = panelB.querySelector('input')!;
    inputB.value = 'entity'; inputB.dispatchEvent(new Event('input'));
    inputA.dispatchEvent(new Event('input'));
    expect(docA.querySelectorAll('[data-nsp-field-highlight]')).toHaveLength(0);
    expect(targetsA.map((element) => element.getAttribute('style'))).toEqual([null, null]);
    expect(docB.querySelectorAll('[data-nsp-field-highlight]')).toHaveLength(2);
    await scopeA.dispose();
    expect(docB.querySelectorAll('[data-nsp-field-highlight]')).toHaveLength(2);
    const native = docB.getElementById('entity')!;
    native.style.setProperty('background-color', 'purple', 'important');
    Array.from(panelB.querySelectorAll('button')).find((button) => button.textContent === 'Clear highlights')!.click();
    expect(docB.querySelectorAll('[data-nsp-field-highlight]')).toHaveLength(0);
    expect(native.style.backgroundColor).toBe('purple');
    expect(native.style.getPropertyPriority('background-color')).toBe('important');
    await scopeB.dispose();
  });
});
