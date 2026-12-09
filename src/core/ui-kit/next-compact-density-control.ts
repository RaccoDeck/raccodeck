import type { FeatureContext } from '../feature-contract';
import { createSvgIcon } from '../icons/svg-icon';
import { subscribeToFeatureStorage } from '../storage/feature-toggles';
import { NEXT_DENSITY_COMMAND_ID, resolveNextDensityTarget, watchNextDensityTarget } from '../netsuite/next-density-target';
import { isNextDensityCommandPending, readNextDensityEnabled, subscribeNextDensityCommand, toggleNextCompactDensity } from '../next-compact-density-toggle';
import { subscribeToLocale, t } from '../../ui/i18n';
import { bindShadowTheme } from './shadow-theme';
import { createStatusRegion } from './status-region';
import { redwoodTokenCss } from './redwood-tokens';

export interface NextDensityControl { host: HTMLElement; dispose: () => void }

/** Inline control: its parent already owns the overlay layer. No portal or z-index. */
export function createNextCompactDensityControl(doc: Document, context: FeatureContext,
  placement: 'palette' | 'toolbar'): NextDensityControl {
  const host = doc.createElement('div');
  host.dataset.nspShadowSurface = 'next-compact-density-control';
  host.dataset.commandId = NEXT_DENSITY_COMMAND_ID;
  const root = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = `${redwoodTokenCss}
:host { display: block; color: var(--nsp-rds-text-primary); font: var(--nsp-rds-type-control); }
:host([hidden]) { display: none; }
.nsp-density-toggle { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px;
  border: 1px solid var(--nsp-rds-border-enabled); border-radius: var(--nsp-rds-radius-md); color: inherit;
  background: var(--nsp-rds-surface-base); font: inherit; text-align: start; cursor: pointer; }
.nsp-density-toggle:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
.nsp-density-toggle:disabled { cursor: default; opacity: .65; }
.nsp-density-track { width: 28px; height: 16px; flex: 0 0 auto; border-radius: 8px; background: var(--nsp-rds-text-secondary); margin-inline-start: auto; }
.nsp-density-knob { display: block; width: 12px; height: 12px; margin: 2px; border-radius: 50%; background: var(--nsp-rds-surface-base); }
.nsp-density-toggle[aria-checked="true"] .nsp-density-track { background: var(--nsp-rds-text-success); }
.nsp-density-toggle[aria-checked="true"] .nsp-density-knob { transform: translateX(12px); }
.nsp-density-label { flex: 1; }
.nsp-density-status { display: block; font-size: .9em; margin-top: 4px; }
`;
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'nsp-density-toggle';
  button.disabled = true;
  const label = doc.createElement('span');
  label.className = 'nsp-density-label';
  const track = doc.createElement('span');
  track.className = 'nsp-density-track';
  track.setAttribute('aria-hidden', 'true');
  const knob = doc.createElement('span');
  knob.className = 'nsp-density-knob';
  track.append(knob);
  button.append(createSvgIcon(doc, 'table'), label, track);
  const status = createStatusRegion({ document: doc, className: 'nsp-density-status' });
  root.append(style, button, status.element);

  let disposed = false;
  let readSequence = 0;
  let enabled: boolean | undefined;
  let message: 'loading' | 'updating' | 'failed' | 'unavailable' | undefined = 'loading';
  const translate = () => {
    const name = t('nextCompactDensityName', 'Next compact density');
    label.textContent = name;
    button.setAttribute('aria-label', name);
    button.title = t('nextCompactDensityDescription', 'Reduce spacing in supported Next forms, tables and hybrid record views. Experimental.');
    const messages = {
      loading: ['nextDensityLoading', 'Reading density preference…'],
      updating: ['nextDensityUpdating', 'Updating density preference…'],
      failed: ['nextDensityFailed', 'Density preference could not be confirmed. Try again.'],
      unavailable: ['nextDensityUnavailable', 'Compact density is unavailable on this page.'],
    } as const;
    if (message) {
      const [key, fallback] = messages[message];
      status.setText(t(key, fallback), { busy: message === 'loading' || message === 'updating' });
    } else {
      status.setText(enabled ? t('nextDensityOn', 'Compact density is on.') : t('nextDensityOff', 'Compact density is off.'), { busy: false });
    }
  };
  const refresh = async () => {
    if (disposed) return;
    const generation = ++readSequence;
    const admitted = Boolean(resolveNextDensityTarget(context));
    host.hidden = !admitted;
    button.disabled = true;
    const busy = isNextDensityCommandPending();
    button.setAttribute('aria-busy', String(busy));
    if (!admitted) { message = 'unavailable'; translate(); return; }
    try {
      const value = await readNextDensityEnabled();
      if (disposed || generation !== readSequence) return;
      enabled = value;
      button.setAttribute('role', placement === 'toolbar' ? 'menuitemcheckbox' : 'switch');
      button.setAttribute('aria-checked', String(enabled));
      message = busy ? 'updating' : undefined;
      button.disabled = busy;
    } catch {
      if (disposed || generation !== readSequence) return;
      enabled = undefined;
      button.removeAttribute('role');
      button.removeAttribute('aria-checked');
      message = 'failed';
      // Clicking retries the strict read; no unverified state is inverted.
      button.disabled = busy;
    }
    translate();
  };
  const onClick = async () => {
    if (disposed || button.disabled) return;
    button.disabled = true;
    try {
      await toggleNextCompactDensity(context);
      if (!disposed) await refresh();
    } catch {
      if (disposed) return;
      await refresh();
      if (disposed) return;
      message = resolveNextDensityTarget(context) ? 'failed' : 'unavailable';
      translate();
    }
  };
  const removers: Array<() => void> = [];
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    readSequence += 1;
    const failures: unknown[] = [];
    const cleanup = [
      () => button.removeEventListener('click', onClick),
      () => context.scope?.signal.removeEventListener('abort', dispose),
      ...removers.splice(0).reverse(),
      () => host.remove(),
    ];
    for (const remove of cleanup) {
      try { remove(); } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, 'Next density control cleanup was incomplete.');
  };
  try {
    button.addEventListener('click', onClick);
    removers.push(bindShadowTheme(host));
    removers.push(subscribeToLocale(translate));
    removers.push(subscribeToFeatureStorage(changes => {
      if (changes.togglesChanged) void refresh();
    }));
    removers.push(subscribeNextDensityCommand(() => { void refresh(); }));
    removers.push(watchNextDensityTarget(context, () => { void refresh(); }));
    context.scope?.signal.addEventListener('abort', dispose, { once: true });
    if (context.scope?.signal.aborted) dispose();
    else translate();
  } catch (error) {
    try { dispose(); }
    catch (cleanupError) { throw new AggregateError([error, cleanupError], 'Next density control setup failed.'); }
    throw error;
  }
  return { host, dispose };
}
