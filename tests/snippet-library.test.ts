// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderSnippetLibraryPanel } from '../src/modules/snippet-library/module.entry';
import { disposeLocaleRuntime, setTestLocale } from '../src/ui/i18n';

// The render-only fixture must never launch the Workbench or extension services.
vi.mock('../src/core/ui-kit/workbench', () => ({
  openWorkbench: () => { throw new Error('Render-only fixture refuses launch'); },
}));
vi.mock('wxt/browser', () => ({ browser: {
  i18n: { getMessage: () => '', getUILanguage: () => 'en-US' },
} }));

afterEach(() => {
  document.body.replaceChildren();
  disposeLocaleRuntime();
});

const titles = ['Current record field values', 'Saved search load smoke read', 'SuiteQL SELECT template'];
const cases = [
  { locale: 'en', label: 'Filter snippets', empty: 'No snippets match this filter.' },
  { locale: 'fr', label: 'Filtrer les snippets', empty: 'Aucun snippet ne correspond à ce filtre.' },
] as const;

describe.each(cases)('Snippet Library filter ($locale)', ({ locale, label, empty }) => {
  function render() {
    setTestLocale(locale);
    const container = document.createElement('div');
    document.body.append(container);
    renderSnippetLibraryPanel(container);
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    return { container, input };
  }

  it('gives the filter a visible associated accessible label', () => {
    const { input } = render();
    expect(input.labels?.length).toBe(1);
    expect(input.labels?.[0].querySelector('.nsp-rds-field-label')?.textContent).toBe(label);
  });

  it('announces no matches and restores matching cards without replacing the focused input', () => {
    const { container, input } = render();
    const renderedTitles = () => Array.from(container.querySelectorAll('article strong'), node => node.textContent);
    const filter = (value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(container.querySelector('input')).toBe(input);
      expect(document.activeElement).toBe(input);
    };
    expect(renderedTitles()).toEqual(titles);
    input.focus();
    for (const query of ['missing-snippet-fixture-178', 'missing-snippet-fixture-178', 'another absent query']) {
      filter(query);
      expect(renderedTitles()).toEqual([]);
      expect(container.querySelectorAll('[role="status"]').length).toBe(1);
      const status = container.querySelector('[role="status"]');
      expect(status?.textContent).toBe(empty);
      expect(status?.getAttribute('aria-live')).toBe('polite');
    }
    filter('N/search');
    expect(renderedTitles()).toEqual(['Saved search load smoke read']);
    expect(container.querySelector('[role="status"]')).toBeNull();
    for (const query of ['', '   ']) {
      filter(query);
      expect(renderedTitles()).toEqual(titles);
      expect(container.querySelector('[role="status"]')).toBeNull();
    }
  });
});
