// @vitest-environment happy-dom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderStockHudElement, removeStockHud } from '../src/modules/sales-order-quick-stock-hud/presentation';
import { evaluateStockHud, type ItemStockAvailability } from '../src/modules/sales-order-quick-stock-hud/stock-calculator';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import { disposeLocaleRuntime, formatDate, formatNumber, setTestLocale } from '../src/ui/i18n';
import english from '../public/_locales/en/messages.json';
import french from '../public/_locales/fr/messages.json';
import translations from './sales-order-quick-stock-hud-locales.json';

const asOf = '2026-11-09T14:00:00.000Z';
const restoreLabels: Array<() => void> = [];
const huds: HTMLElement[] = [];
beforeAll(() => {
  // The coordinator owns the public dictionary delta already supplied by v2.
  for (const [key, en, fr] of translations) for (const [catalogue, value] of [[english, en], [french, fr]] as const) {
    const labels = catalogue as Record<string, { message: string }>;
    const original = labels[key]; labels[key] = { message: value };
    restoreLabels.push(() => { if (original) labels[key] = original; else delete labels[key]; });
  }
});
afterAll(() => restoreLabels.forEach(restore => restore()));
beforeEach(() => { document.body.replaceChildren(); setTestLocale('en'); });
afterEach(() => {
  huds.splice(0).forEach(removeStockHud); document.body.replaceChildren();
  disposeLocaleRuntime(); resetObserverBus(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});
function open(stock: Partial<ItemStockAvailability> = {}, theme: 'light' | 'dark' = 'light') {
  const hud = renderStockHudElement(document, evaluateStockHud({
    itemId: '', itemText: 'Synthetic component', quantityAvailable: 22, quantityRequested: 3,
    quantityCommitted: 0, quantityOnHand: 25, locationText: 'Warehouse Alpha', locationSource: 'inventorylocation',
    provenance: { source: 'netsuite-dom', asOf, state: 'estimated' }, ...stock,
  }));
  huds.push(hud); hud.dataset.theme = theme; document.body.append(hud);
  hud.shadowRoot!.querySelector<HTMLButtonElement>('[data-stock-trigger]')!.click();
  return document.querySelector('[data-nsp-shadow-surface="stock-hud-details"]')!.shadowRoot!;
}
const field = (root: ShadowRoot, name: string) => root.querySelector(`[data-stock-detail-field="${name}"]`)!;
const value = (root: ShadowRoot, name: string) => field(root, name)?.querySelector('dd')?.textContent;

describe('Stock HUD structured detail card', () => {
  it('shows available first, comparable requested/committed quantities and all original context', () => {
    const root = open();
    expect(root.querySelector('.nsp-stock-details__header svg[data-nsp-icon="package"]')).not.toBeNull();
    expect(root.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby')).toBe('nsp-stock-details-heading');
    expect(root.querySelector('.nsp-stock-details__item')?.textContent).toBe('Synthetic component');
    expect(root.querySelector('[role="dialog"]')?.getAttribute('aria-describedby')).toBe('nsp-stock-details-item');
    expect(root.querySelector('.nsp-stock-details__text')?.tagName).toBe('DIV');
    expect(Array.from(root.querySelectorAll('[data-stock-detail-field]')).map(node => node.getAttribute('data-stock-detail-field')))
      .toEqual(['available', 'requested', 'committed', 'onHand', 'location', 'units', 'observedAt']);
    expect(field(root, 'available').closest('dl')).not.toBeNull();
    expect(field(root, 'available').querySelector('dt')?.textContent).toBe('Page avail');
    expect(value(root, 'available')).toBe('22'); expect(value(root, 'requested')).toBe('3'); expect(value(root, 'committed')).toBe('0');
    expect(field(root, 'requested').parentElement).toBe(field(root, 'committed').parentElement);
    expect(value(root, 'onHand')).toBe('25'); expect(value(root, 'location')).toBe('Warehouse Alpha'); expect(value(root, 'units')).toBe('Unknown');
    expect(field(root, 'location').querySelector('dt')?.textContent).toBe('Inventory location');
    const footer = root.querySelector('footer')!;
    expect(footer.querySelector('time')?.dateTime).toBe(asOf);
    expect(footer.querySelector('time')?.textContent).toBe(formatDate(asOf, { dateStyle: 'short', timeStyle: 'medium' }));
    expect(footer.textContent).toContain('server stock, unit conversion and deliverability are not verified');
    expect(root.querySelector('[data-stock-detail-tone]')?.getAttribute('data-stock-detail-tone')).toBe('info');
  });
  it.each([[0, 2, 'danger'], [-3.25, 2, 'danger'], [2.5, 3, 'warning'], [0.0000000000001, 0, 'info']] as const)
    ('retains signed/zero/precise available %s separately from the request %s', (available, requested, tone) => {
      const root = open({ quantityAvailable: available, quantityRequested: requested });
      expect(value(root, 'available')).toBe(formatNumber(available, { maximumSignificantDigits: 21 }));
      expect(value(root, 'requested')).toBe(formatNumber(requested, { maximumSignificantDigits: 21 }));
      expect(root.querySelector('[data-stock-detail-tone]')?.getAttribute('data-stock-detail-tone')).toBe(tone);
    });
  it('makes absent and invalid observations explicit without converting them to zero', () => {
    const root = open({ itemText: '', quantityAvailable: undefined, quantityRequested: Number.NaN,
      quantityOnHand: Number.POSITIVE_INFINITY, quantityCommitted: undefined, locationText: '', unitsText: '',
      provenance: { source: 'netsuite-dom', asOf: 'not-a-date', state: 'incomplete' } });
    for (const name of ['available', 'requested', 'committed', 'onHand', 'location', 'units', 'observedAt']) expect(value(root, name)).toBe('Unknown');
    expect(root.querySelector('time')).toBeNull(); expect(root.querySelector('.nsp-stock-details__item')).toBeNull();
    expect(root.querySelector('[role="dialog"]')?.hasAttribute('aria-describedby')).toBe(false);
    expect(root.querySelector('.nsp-stock-details__reason')?.textContent).toContain('cannot be established');
  });
  it('retains a readable observed quantity when only the request is unknown, with neutral explanation', () => {
    const root = open({ quantityRequested: undefined, unknownReason: 'request-invalid' });
    expect(value(root, 'available')).toBe('22'); expect(value(root, 'requested')).toBe('Unknown');
    expect(root.querySelector('[data-stock-detail-tone]')?.getAttribute('data-stock-detail-tone')).toBe('neutral');
    expect(root.querySelector('.nsp-stock-details__reason')?.textContent).toContain('requested quantity is missing');
  });
  it.each(['stale', 'unknown'] as const)('masks every former numeric quantity for %s provenance, including hidden markup', state => {
    const root = open({ quantityAvailable: 12345, quantityRequested: 23456, quantityOnHand: 34567, quantityCommitted: 45678,
      unknownReason: 'context-changed', provenance: { source: 'netsuite-dom', asOf, state } });
    for (const name of ['available', 'requested', 'committed', 'onHand']) expect(value(root, name)).toBe('Unknown');
    expect(root.innerHTML).not.toMatch(/12,?345|23,?456|34,?567|45,?678/);
    expect(root.querySelector('.nsp-stock-details__reason')?.textContent).toContain('Waiting for a new visible availability');
    expect(value(root, 'location')).toBe('Warehouse Alpha');
    expect(root.querySelector('[data-stock-detail-tone]')?.getAttribute('data-stock-detail-tone')).toBe('neutral');
  });
  it.each([['en', 'light'], ['en', 'dark'], ['fr', 'light'], ['fr', 'dark']] as const)
    ('uses real %s labels in the %s portal at a 320px viewport', (locale, theme) => {
      setTestLocale(locale); vi.stubGlobal('innerWidth', 320);
      const root = open({ quantityAvailable: 22.5 }, theme);
      expect(root.host.getAttribute('data-theme')).toBe(theme);
      expect(root.querySelector<HTMLElement>('[role="dialog"]')?.style.width).toBe('304px');
      expect(field(root, 'available').querySelector('dt')?.textContent).toBe(locale === 'fr' ? 'Dispo affichée' : 'Page avail');
      expect(field(root, 'requested').querySelector('dt')?.textContent).toBe(locale === 'fr' ? 'Demandé' : 'Requested');
      expect(field(root, 'committed').querySelector('dt')?.textContent).toBe(locale === 'fr' ? 'Réservé' : 'Committed');
      expect(field(root, 'location').querySelector('dt')?.textContent).toBe(locale === 'fr' ? 'Emplacement de stock' : 'Inventory location');
      expect(value(root, 'units')).toBe(locale === 'fr' ? 'Inconnu' : 'Unknown');
      expect(value(root, 'available')).toBe(locale === 'fr' ? '22,5' : '22.5');
    });
  it('keeps the complete long item identity accessible and treats all native labels as text', () => {
    const itemText = '<img src=x onerror=alert(1)> ' + 'Long item identity '.repeat(20);
    const locationText = '<script>location</script>'; const unitsText = '<b>boxes</b>';
    const root = open({ itemText, locationText, unitsText, locationSource: 'location' });
    expect(root.querySelector('#nsp-stock-details-item')?.textContent).toBe(itemText);
    expect(root.querySelector('[role="dialog"]')?.getAttribute('aria-describedby')).toBe('nsp-stock-details-item');
    expect(value(root, 'location')).toBe(locationText); expect(value(root, 'units')).toBe(unitsText);
    expect(field(root, 'location').querySelector('dt')?.textContent).toBe('Line location');
    expect(root.querySelector('img, script, b')).toBeNull();
  });
});
