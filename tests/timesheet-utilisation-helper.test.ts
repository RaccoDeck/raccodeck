// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';
import { timesheetUtilisationHelperManifest } from '../src/modules/timesheet-utilisation-helper/module.manifest';
import {
  clearStopwatchInterval,
  formatDecimalHours,
  formatElapsedTime,
  renderTimesheetUtilisationPanel,
} from '../src/modules/timesheet-utilisation-helper/module.entry';

vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: vi.fn(async () => 'en'),
  setUiLanguagePreference: vi.fn(async () => undefined),
  subscribeToUiLanguagePreference: vi.fn(() => () => undefined),
}));

const URL = 'https://123456.app.netsuite.com/app/accounting/transactions/timebill.nl';
function mountedContainer(): HTMLDivElement {
  const node = document.createElement('div'); document.body.append(node); return node;
}
describe('timesheet-utilisation-helper module', () => {
  beforeEach(() => {
    clearStopwatchInterval();
    vi.useRealTimers();
    window.location.href = URL;
    document.body.replaceChildren();
  });
  afterEach(() => { clearStopwatchInterval(); disposeLocaleRuntime(); vi.useRealTimers(); vi.restoreAllMocks(); });

  it('declares attribution inspiration and manifest metadata', () => {
    expect(timesheetUtilisationHelperManifest.id).toBe('timesheet-utilisation-helper');
    expect(timesheetUtilisationHelperManifest.inspirations).toBeDefined();
    expect(timesheetUtilisationHelperManifest.inspirations?.some((i) => i.sourceId === 'openair-extension')).toBe(true);
    expect(timesheetUtilisationHelperManifest.keywords).toContain('stopwatch');
    expect(timesheetUtilisationHelperManifest.keywords).toContain('openair');
    expect(timesheetUtilisationHelperManifest.keywords).toContain('decimal-hours');
  });

  it('calculates decimal hours accurately', () => {
    expect(formatDecimalHours(0)).toBe('0.00');
    expect(formatDecimalHours(900)).toBe('0.25');
    expect(formatDecimalHours(1800)).toBe('0.50');
    expect(formatDecimalHours(2700)).toBe('0.75');
    expect(formatDecimalHours(3600)).toBe('1.00');
    expect(formatDecimalHours(5400)).toBe('1.50');
    expect(formatDecimalHours(6300)).toBe('1.75');
    expect(formatDecimalHours(28800)).toBe('8.00');
    expect(formatDecimalHours(-10)).toBe('0.00');
  });

  it('formats elapsed time into HH:MM:SS', () => {
    expect(formatElapsedTime(0)).toBe('00:00:00');
    expect(formatElapsedTime(9)).toBe('00:00:09');
    expect(formatElapsedTime(65)).toBe('00:01:05');
    expect(formatElapsedTime(3600)).toBe('01:00:00');
    expect(formatElapsedTime(3661)).toBe('01:01:01');
    expect(formatElapsedTime(86400)).toBe('24:00:00');
  });

  it('renders stopwatch card with Redwood controls and allows timer interaction', () => {
    vi.useFakeTimers();
    const container = mountedContainer();
    renderTimesheetUtilisationPanel(
      container,
      'https://123456.app.netsuite.com/app/accounting/transactions/timebill.nl',
    );

    const stopwatchCard = container.querySelector('[data-nsp-stopwatch="1"]');
    expect(stopwatchCard).not.toBeNull();

    const display = container.querySelector<HTMLElement>('[data-testid="stopwatch-display"]')!;
    const badge = container.querySelector<HTMLElement>('[data-testid="stopwatch-decimal-badge"]')!;
    const startBtn = container.querySelector<HTMLButtonElement>('[data-testid="stopwatch-start-btn"]')!;
    const resetBtn = container.querySelector<HTMLButtonElement>('[data-testid="stopwatch-reset-btn"]')!;
    const status = container.querySelector<HTMLElement>('[data-testid="stopwatch-status"]')!;

    expect(display.textContent).toBe('00:00:00');
    expect(badge.textContent).toBe('0.00 hrs');
    expect(resetBtn.disabled).toBe(true);

    // Start timer
    startBtn.click();
    expect(status.textContent).toContain('Timer running');

    // Advance 3600 seconds (1 hour)
    vi.advanceTimersByTime(3600 * 1000);
    expect(display.textContent).toBe('01:00:00');
    expect(badge.textContent).toBe('1.00 hrs');
    expect(resetBtn.disabled).toBe(false);

    // Pause timer
    startBtn.click();
    expect(status.textContent).toContain('Timer paused at 1.00 hrs');

    // Advance another 100 seconds (should not tick while paused)
    vi.advanceTimersByTime(100 * 1000);
    expect(display.textContent).toBe('01:00:00');

    // Reset timer
    resetBtn.click();
    expect(display.textContent).toBe('00:00:00');
    expect(badge.textContent).toBe('0.00 hrs');
    expect(status.textContent).toContain('Timer reset');

    clearStopwatchInterval();
    vi.useRealTimers();
  });

  it('copies decimal hours to clipboard from stopwatch', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const container = mountedContainer();
    renderTimesheetUtilisationPanel(
      container,
      'https://123456.app.netsuite.com/app/accounting/transactions/timebill.nl',
    );

    const copyBtn = container.querySelector<HTMLButtonElement>('[data-testid="stopwatch-copy-decimal-btn"]')!;
    expect(copyBtn).not.toBeNull();

    copyBtn.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('0.00'));
    await vi.waitFor(() => expect(container.querySelector('[data-testid="stopwatch-status"]')?.textContent).toContain('Copied 0.00 hrs'));
  });

  it('measures elapsed wall time despite delayed interval delivery', () => {
    vi.useFakeTimers();
    const container = mountedContainer();
    renderTimesheetUtilisationPanel(container, URL);
    container.querySelector<HTMLButtonElement>('[data-testid="stopwatch-start-btn"]')!.click();
    vi.setSystemTime(Date.now() + 90_000);
    vi.advanceTimersByTime(1000);
    expect(container.querySelector('[data-testid="stopwatch-display"]')?.textContent).toBe('00:01:31');
  });

  it('owns each timer separately and stops on panel scope disposal or replacement', async () => {
    vi.useFakeTimers();
    const first = mountedContainer();
    const second = mountedContainer();
    const scope = new LifecycleScope();
    renderTimesheetUtilisationPanel(first, URL, document, { scope, url: URL });
    renderTimesheetUtilisationPanel(second, URL);
    const oldStart = first.querySelector<HTMLButtonElement>('[data-testid="stopwatch-start-btn"]')!;
    oldStart.click();
    second.querySelector<HTMLButtonElement>('[data-testid="stopwatch-start-btn"]')!.click();
    await scope.dispose();
    vi.advanceTimersByTime(2000);
    expect(first.children).toHaveLength(0);
    expect(second.querySelector('[data-testid="stopwatch-display"]')?.textContent).toBe('00:00:02');
    oldStart.click();
    renderTimesheetUtilisationPanel(second, URL);
    vi.advanceTimersByTime(2000);
    expect(second.querySelector('[data-testid="stopwatch-display"]')?.textContent).toBe('00:00:00');
  });

  it('suppresses duplicate copies, reports failures and ignores late completion after closure', async () => {
    let finish!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = mountedContainer();
    const scope = new LifecycleScope();
    renderTimesheetUtilisationPanel(container, URL, document, { scope, url: URL });
    const copy = container.querySelector<HTMLButtonElement>('[data-testid="stopwatch-copy-decimal-btn"]')!;
    copy.click(); copy.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(copy.getAttribute('aria-busy')).toBe('true');
    await scope.dispose();
    finish(); await Promise.resolve(); await Promise.resolve();
    expect(container.children).toHaveLength(0);
    expect(copy.textContent).not.toContain('Copied');

    writeText.mockRejectedValueOnce(new Error('denied'));
    renderTimesheetUtilisationPanel(container, URL);
    container.querySelector<HTMLButtonElement>('[data-testid="stopwatch-copy-decimal-btn"]')!.click();
    await vi.waitFor(() => expect(container.querySelector('[data-testid="stopwatch-status"]')?.textContent).toContain('Copy failed'));
  });

  it('localizes without replacing controls or resetting the timer, and never edits native fields', async () => {
    await initializeLocale();
    const input = document.createElement('input'); input.value = '7.5'; document.body.append(input);
    const container = mountedContainer();
    renderTimesheetUtilisationPanel(container, URL);
    const start = container.querySelector<HTMLButtonElement>('[data-testid="stopwatch-start-btn"]')!;
    start.click(); start.focus();
    await setLocalePreference('fr');
    expect(container.querySelector('[data-testid="stopwatch-start-btn"]')).toBe(start);
    expect(start.textContent).toBe('Pause');
    expect(container.querySelector('[data-testid="stopwatch-status"]')?.textContent).toContain('Chronomètre en cours');
    expect(document.activeElement).toBe(start);
    expect(input.value).toBe('7.5');
    expect(container.querySelector('th')?.scope).toBe('col');
    expect(container.querySelector('caption')?.textContent).toBe('Heures visibles par projet');
  });
});
