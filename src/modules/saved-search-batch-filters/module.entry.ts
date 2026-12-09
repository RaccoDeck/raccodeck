import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { isNativeHandlerSlotVacant, resolveNativeControlPage, watchNativeControlPage, type NativeControlPage } from '../../core/netsuite/native-control-page';
import { redwoodPrimitiveCss } from '../../core/ui-kit/redwood-primitives';
import { resolveNetSuitePageContext } from '../../platform/netsuite/page-context';
import { createNetSuitePlacementLease, type NetSuitePlacementLease } from '../../platform/netsuite/placement-lease';
import { getLocaleSnapshot, initializeLocale, subscribeToLocale, t } from '../../ui/i18n';
import { BatchFiltersControl } from './BatchFiltersControl';

const OWNER = 'saved-search-batch-filters';
export const CONTAINER_ID = 'nsp-sfb-container';
export const BUTTON_ID = 'nsp-sfb-apply-button';
const OWNED = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot]';
const STYLES = redwoodPrimitiveCss + `
  :host { all: initial; display: inline-block; margin: var(--nsp-rds-space-sm); }
  .controls { display: flex; align-items: center; flex-wrap: wrap; gap: var(--nsp-rds-space-sm); }
`;

export function isSavedSearchResultsPage(value: string): boolean {
  const url = resolveSameOriginNetSuiteHttpsUrl(value, value);
  return Boolean(url && /^\/app\/common\/search\/(?:savedsearchresults|adhocsearchresults)\.nl$/.test(url.pathname));
}

interface FilterForm { form: HTMLFormElement; body: HTMLElement; selects: HTMLSelectElement[]; }
/** Only one recognized native filter form, containing simple select controls. */
function readFilterForm(page: NativeControlPage): FilterForm | undefined {
  if (!isSavedSearchResultsPage(page.url)) return undefined;
  const bodies = [...page.document.querySelectorAll<HTMLElement>('.uir-filters-body')].filter((el) => !el.closest(OWNED));
  if (bodies.length !== 1) return undefined;
  const body = bodies[0];
  const form = body.closest('form');
  if (!form || !['searchfilters', 'filterform'].includes(form.id || form.name)) return undefined;
  if (body.querySelector('input:not([type="hidden"]), textarea, [role="combobox"], [data-oj-binding-provider], oj-select-single, oj-select-many')) return undefined;
  const action = resolveSameOriginNetSuiteHttpsUrl(form.getAttribute('action'), page.url);
  if (!action || !isSavedSearchResultsPage(action.href)) return undefined;
  const selects = [...body.querySelectorAll('select')].filter((select) => !select.closest(OWNED));
  if (!selects.length || selects.length > 30 || selects.some((select) => select.form !== form || !select.name || !select.id
    || select.multiple || select.disabled || select.hidden || select.size > 1 || select.getAttribute('role')
    || [...body.querySelectorAll('[id]')].filter((el) => el.id === select.id).length !== 1)) return undefined;
  if (new Set(selects.map((select) => select.name)).size !== selects.length) return undefined;
  return { form, body, selects };
}

interface Mount {
  document: Document;
  url: string;
  form: FilterForm;
  host: HTMLElement;
  handlers: Map<HTMLSelectElement, string>;
  lease: NetSuitePlacementLease;
  dispose: () => void;
}
let active: { context: FeatureContext; dispose: () => void } | undefined;

export function mountBatchFilters(context: FeatureContext): () => void {
  if (context.scope?.signal.aborted) return () => undefined;
  let stopped = false;
  let mounted: Mount | undefined;
  const contested = new WeakSet<HTMLFormElement>();
  const unmount = () => { mounted?.dispose(); mounted = undefined; };
  const refresh = (page: NativeControlPage | undefined) => {
    if (stopped) return;
    const form = page && readFilterForm(page);
    if (mounted) {
      const same = page?.document === mounted.document && page.url === mounted.url && form?.body === mounted.form.body
        && form.selects.length === mounted.form.selects.length && form.selects.every((el, i) => el === mounted!.form.selects[i]);
      const conflict = [...mounted.handlers.keys()].some((select) => !isNativeHandlerSlotVacant(select, 'onchange'));
      if (conflict) contested.add(mounted.form.form);
      if (!same || conflict || contested.has(mounted.form.form)) unmount();
      else {
        mounted.lease.reconcile();
        return;
      }
    }
    if (!page || !form || contested.has(form.form)) { context.reportState?.('blocked', 'ui-unavailable'); return; }
    if (page.document.getElementById(CONTAINER_ID)) { context.reportState?.('blocked', 'anchor-unavailable'); return; }
    // Opaque restoration data: never parse/evaluate/call handler text, replace
    // globals, or suppress propagation to other feature listeners.
    const handlers = new Map<HTMLSelectElement, string>();
    const initialValues = new Map<HTMLSelectElement, string>();
    for (const select of form.selects) {
      const attribute = select.getAttribute('onchange');
      if (!attribute?.trim()) { context.reportState?.('blocked', 'ui-unavailable'); return; }
      handlers.set(select, attribute);
      initialValues.set(select, select.value);
    }

    let hostElement: HTMLElement | undefined;
    let reactRoot: Root | undefined;
    let lastChanged: HTMLSelectElement | undefined;
    let applying = false;
    let disposed = false;
    let applied = false;

    const onReset = () => {
      if (disposed || applying) return;
      for (const [select, val] of initialValues) {
        if (select.value !== val) {
          select.value = val;
        }
      }
      lastChanged = undefined;
      applied = false;
      updateLabels();
    };

    const updateLabels = () => {
      if (disposed || !reactRoot) return;
      if (hostElement) hostElement.lang = getLocaleSnapshot().language;
      const buttonLabel = t('batchFiltersApply', 'Apply filters');
      const buttonTitle = t('batchFiltersApplyTitle', 'Ask NetSuite to apply the current native filter values');
      const resetLabel = t('batchFiltersReset', 'Reset');
      const resetTitle = t('batchFiltersResetTitle', 'Discard pending filter changes and restore initial selections');
      const disabled = !lastChanged || applying;
      const statusText = lastChanged ? t('batchFiltersPending', 'Filter changes pending')
        : applied ? t('batchFiltersRequested', 'Apply requested from NetSuite')
          : t('batchFiltersReady', 'Choose filter values, then apply.');

      flushSync(() => {
        reactRoot?.render(
          React.createElement(BatchFiltersControl, {
            buttonId: BUTTON_ID,
            buttonLabel,
            buttonTitle,
            disabled,
            statusText,
            statusTone: lastChanged ? 'info' : applied ? 'success' : 'neutral',
            onApply,
            onReset,
            resetLabel,
            resetTitle,
            showReset: Boolean(lastChanged && !applying),
            styles: STYLES,
          }),
        );
      });
    };

    const onChange = (event: Event) => {
      if (disposed || applying || !handlers.has(event.target as HTMLSelectElement)) return;
      const current = resolveNativeControlPage(context);
      if (current?.document !== page.document || current.url !== page.url) { unmount(); return; }
      lastChanged = event.target as HTMLSelectElement;
      applied = false; updateLabels();
    };

    const onApply = () => {
      const current = resolveNativeControlPage(context);
      if (disposed || !lastChanged || context.scope?.signal.aborted) return;
      const currentForm = current && readFilterForm(current);
      if (current?.document !== page.document || current.url !== page.url || currentForm?.body !== form.body
        || currentForm.selects.length !== form.selects.length || currentForm.selects.some((el, i) => el !== form.selects[i])
        || [...handlers.keys()].some((select) => !isNativeHandlerSlotVacant(select, 'onchange'))) { contested.add(form.form); unmount(); return; }
      const changed = lastChanged;
      applying = true; updateLabels();
      // Native browser dispatch owns execution of the restored original handler.
      // Other listeners still receive ordinary bubbling change events.
      for (const [select, value] of handlers) select.setAttribute('onchange', value);
      const restoredProperties = new Map<HTMLSelectElement, HTMLSelectElement['onchange']>();
      for (const select of handlers.keys()) {
        try { restoredProperties.set(select, select.onchange); }
        catch { contested.add(form.form); }
      }
      try {
        const EventConstructor = page.document.defaultView?.Event;
        if (EventConstructor) changed.dispatchEvent(new EventConstructor('change', { bubbles: true }));
        lastChanged = undefined; applied = true;
        for (const select of form.selects) initialValues.set(select, select.value);
      } finally {
        if (!disposed) for (const [select, value] of handlers) {
          try {
            if (select.getAttribute('onchange') === value && restoredProperties.has(select)
              && select.onchange === restoredProperties.get(select)) select.removeAttribute('onchange');
            else contested.add(form.form);
          } catch { contested.add(form.form); }
        }
        applying = false; updateLabels();
      }
    };

    const lease = createNetSuitePlacementLease({
      anchorId: 'search.results',
      ownerId: 'saved-search-batch-filters',
      placement: 'append',
      priority: 10,
      context: () => resolveNetSuitePageContext(page.document, { hostUrl: page.url }),
      createElement: (doc) => {
        const host = doc.createElement('span');
        host.id = CONTAINER_ID;
        host.dataset.nspInjected = OWNER;
        host.dataset.nspShadowSurface = OWNER;
        hostElement = host;
        const shadow = host.attachShadow({ mode: 'open' });
        const root = createRoot(shadow);
        reactRoot = root;
        return host;
      },
      signal: context.scope?.signal,
      onAvailability: (availability) => {
        if (availability === 'available') context.reportState?.('running');
        else if (availability === 'unsupported') context.reportState?.('blocked', 'ui-unavailable');
      },
    });

    if (lease.status !== 'placed' || !hostElement) {
      lease.dispose();
      context.reportState?.('blocked', 'ui-unavailable');
      return;
    }

    const unsubscribeLocale = subscribeToLocale(updateLabels);
    form.body.addEventListener('change', onChange);
    for (const select of handlers.keys()) select.removeAttribute('onchange');

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      unsubscribeLocale();
      form.body.removeEventListener('change', onChange);
      for (const [select, value] of handlers) {
        if (isNativeHandlerSlotVacant(select, 'onchange')) select.setAttribute('onchange', value);
      }
      if (hostElement?.isConnected) {
        try {
          reactRoot?.unmount();
        } catch {
          // Happy DOM destroys document nodes on iframe removal
        }
      }
      reactRoot = undefined;
      lease.dispose();
    };

    mounted = { document: page.document, url: page.url, form, host: hostElement, handlers, lease, dispose };
    updateLabels();
    context.reportState?.('running');
  };
  const removeWatch = watchNativeControlPage(context, OWNER, refresh);
  const dispose = () => {
    if (stopped) return;
    stopped = true; removeWatch(); unmount();
    context.scope?.signal.removeEventListener('abort', dispose);
  };
  context.scope?.signal.addEventListener('abort', dispose, { once: true });
  context.scope?.add(dispose);
  void initializeLocale().catch(() => {
    // A missing/revoked extension storage subscription can reject before the
    // locale service's catalog fallback runs. Keep the already-rendered packaged
    // labels; never turn this optional initialization into an unhandled rejection
    // or publish asynchronous UI after the owning scope has been disposed.
  });
  return dispose;
}

function start(context: FeatureContext): void {
  if (active?.context === context) return;
  active?.dispose();
  active = { context, dispose: mountBatchFilters(context) };
}
const entry: FeatureEntry = { onEnable: start, onPageLoad: start, onDisable() { active?.dispose(); active = undefined; } };
export default entry;
