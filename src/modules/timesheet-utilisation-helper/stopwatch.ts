import { copyTextToClipboard } from '../../core/dom/clipboard';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { createRedwoodBadge, createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { subscribeToLocale, t, translate } from '../../ui/i18n';

export function formatDecimalHours(seconds: number): string {
  return (Math.max(0, Number.isFinite(seconds) ? seconds : 0) / 3600).toFixed(2);
}

export function formatElapsedTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return [Math.floor(safe / 3600), Math.floor((safe % 3600) / 60), safe % 60]
    .map((part) => String(part).padStart(2, '0')).join(':');
}

/** In-memory session only. Disposing the panel ends this timer, never a sibling. */
export function createTimesheetStopwatch(doc: Document, scope: LifecycleScope, activitySignal: AbortSignal, isCurrent: () => boolean): HTMLElement {
  const card = doc.createElement('section');
  card.className = 'nsp-stopwatch-card';
  card.dataset.nspStopwatch = '1';
  const title = doc.createElement('h3');
  const notice = doc.createElement('p');
  notice.className = 'nsp-timesheet-muted';
  const header = doc.createElement('div');
  header.className = 'nsp-timesheet-toolbar';
  const decimalBadge = createRedwoodBadge(doc, '');
  decimalBadge.dataset.testid = 'stopwatch-decimal-badge';
  const display = doc.createElement('div');
  display.className = 'nsp-stopwatch-display';
  display.dataset.testid = 'stopwatch-display';
  const controls = doc.createElement('div');
  controls.className = 'nsp-timesheet-toolbar';
  const start = createRedwoodButton(doc, { icon: 'timer', label: '', variant: 'primary' });
  start.dataset.testid = 'stopwatch-start-btn';
  const reset = createRedwoodButton(doc, { icon: 'refresh', label: '', disabled: true });
  reset.dataset.testid = 'stopwatch-reset-btn';
  const copy = createRedwoodButton(doc, { icon: 'copy', label: '' });
  copy.dataset.testid = 'stopwatch-copy-decimal-btn';
  const status = createRedwoodStatus(doc);
  status.element.dataset.testid = 'stopwatch-status';
  header.append(title, decimalBadge);
  controls.append(start, reset, copy);
  card.append(header, notice, display, controls, status.element);

  let accumulatedMs = 0;
  let startedAt: number | undefined;
  let ticks: LifecycleScope | undefined;
  let copying = false;
  let copiedDecimal = '';
  let state: 'idle' | 'running' | 'paused' | 'reset' | 'copying' | 'copied' | 'error' = 'idle';
  const elapsed = (): number => (accumulatedMs + (startedAt === undefined ? 0 : Math.max(0, Date.now() - startedAt))) / 1000;
  const stop = (): void => {
    accumulatedMs = elapsed() * 1000;
    startedAt = undefined;
    void ticks?.dispose();
    ticks = undefined;
  };
  const update = (): void => {
    display.textContent = formatElapsedTime(elapsed());
    decimalBadge.textContent = translate('timesheetHoursValue', { fallback: '{hours} hrs', params: { hours: formatDecimalHours(elapsed()) } });
    reset.disabled = activitySignal.aborted || elapsed() === 0 && startedAt === undefined;
  };
  const localize = (): void => {
    title.textContent = t('timesheetStopwatchTitle', 'Task Stopwatch & Decimal Hours');
    notice.textContent = t('timesheetStopwatchSession', 'This timer exists only in this panel. Copy its hours before closing; nothing is saved or entered into NetSuite.');
    setRedwoodButtonLabel(start, startedAt !== undefined ? t('timesheetStopwatchPause', 'Pause') : accumulatedMs ? t('timesheetStopwatchResume', 'Resume') : t('timesheetStopwatchStart', 'Start'));
    setRedwoodButtonLabel(reset, t('timesheetStopwatchReset', 'Reset'));
    setRedwoodButtonLabel(copy, t('timesheetStopwatchCopyDecimal', 'Copy decimal hours'));
    const messages = {
      idle: ['timesheetStopwatchReady', 'Ready to time a task.'],
      running: ['timesheetStopwatchRunning', 'Timer running…'],
      paused: ['timesheetStopwatchPaused', 'Timer paused at {hours} hrs.'],
      reset: ['timesheetStopwatchResetDone', 'Timer reset.'],
      copying: ['timesheetCopying', 'Copying…'],
      copied: ['timesheetStopwatchCopied', 'Copied {hours} hrs to clipboard.'],
      error: ['timesheetCopyFailed', 'Copy failed. Check clipboard access and retry.'],
    } as const;
    const [key, fallback] = messages[state];
    status.setText(activitySignal.aborted ? t('timesheetStale', 'The page changed. Reopen this tool before copying or timing another task.') : translate(key, { fallback, params: { hours: state === 'copied' ? copiedDecimal : formatDecimalHours(elapsed()) } }), { busy: copying && !activitySignal.aborted });
    status.setTone(activitySignal.aborted ? 'warning' : state === 'error' ? 'danger' : state === 'copied' ? 'success' : 'neutral');
    copy.disabled = copying || activitySignal.aborted;
    start.disabled = activitySignal.aborted;
    copy.setAttribute('aria-busy', String(copying));
    update();
  };
  scope.listen(start, 'click', () => {
    if (!isCurrent()) return;
    if (startedAt !== undefined) { stop(); state = 'paused'; }
    else {
      startedAt = Date.now();
      state = 'running';
      ticks = new LifecycleScope();
      ticks.interval(() => { if (isCurrent()) update(); else stop(); }, 1000);
    }
    localize();
  });
  scope.listen(reset, 'click', () => {
    if (!isCurrent()) return;
    stop(); accumulatedMs = 0; state = 'reset'; localize();
  });
  scope.listen(copy, 'click', async () => {
    if (copying || !isCurrent()) return;
    copiedDecimal = formatDecimalHours(elapsed());
    copying = true; state = 'copying'; localize();
    try {
      await copyTextToClipboard(copiedDecimal, doc, { signal: activitySignal, timeoutMs: 5000 });
      if (!isCurrent()) return;
      state = 'copied';
    } catch {
      if (!isCurrent()) return;
      state = 'error';
    } finally {
      if (isCurrent()) { copying = false; localize(); }
    }
  });
  scope.add(subscribeToLocale(localize));
  scope.listen(activitySignal, 'abort', () => {
    stop();
    start.disabled = true; reset.disabled = true; copy.disabled = true;
    copying = false;
    copy.removeAttribute('aria-busy');
    status.setText(t('timesheetStale', 'The page changed. Reopen this tool before copying or timing another task.'));
    status.setTone('warning');
  });
  scope.add(stop);
  localize();
  return card;
}
