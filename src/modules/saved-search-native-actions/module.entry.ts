import { defineLifecycle } from '../../platform/contracts';
import type { FeatureContext, FeaturePanelHelpers } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { sha256Hex } from '../../core/security/hash';
import { registerSavedSearchNativeRuntime, getSavedSearchNativeRuntimeSignal } from '../../core/write/saved-search-native-authorization';
import { t, subscribeToLocale } from '../../ui/i18n';
import { findNativeSavedSearchAction, isVisibleNativeSavedSearchAction, clickNativeSavedSearchAction, type NativeSavedSearchActionKind } from './native-saved-search-actions';
import { captureNativeSavedSearchControl, captureNativeSavedSearchFormEvidence, isNativeSavedSearchControlSnapshotCurrent, isTrustedNativeSavePreviewForm } from './native-control-snapshot';
import { canDelegateSavedSearchNativeAction, getSavedSearchNativeActionBlockReason, runSavedSearchNativeAction, type NativeActionResult } from './native-action-executor';

const supportsPath = (pathname: string) => /^\/app\/common\/search\/(?:search|savedsearch)[a-z0-9_-]*\.nl$/i.test(pathname);

function findVisibleResultsLink(root: ParentNode, pageUrl: string): { anchor: HTMLAnchorElement; url: string } | undefined {
  const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))
    .filter(isVisibleNativeSavedSearchAction)
    .map((anchor) => ({ anchor, target: resolveSameOriginNetSuiteHttpsUrl(anchor.getAttribute('href'), pageUrl) }))
    .filter(({ target }) => target?.pathname === '/app/common/search/savedsearchresults.nl');
  const urls = new Set(links.map(({ target }) => target!.href));
  if (urls.size !== 1) return undefined;
  return { anchor: links[0].anchor, url: links[0].target!.href };
}

export function findVisibleSameOriginSavedSearchResultsUrl(root: ParentNode = document, pageUrl = location.href): string | undefined {
  return findVisibleResultsLink(root, pageUrl)?.url;
}

function activate(context: FeatureContext): void {
  if (!context.scope) return;
  const target = resolveFeatureContentTarget(context, document, supportsPath);
  registerSavedSearchNativeRuntime(target.contentDocument, target.expectedUrl, context.scope);
}

export function renderSavedSearchNativeActionsPanel(
  container: HTMLElement,
  context: Partial<Pick<FeatureContext, 'scope' | 'uiAdapter' | 'url'>>,
  helpers?: FeaturePanelHelpers,
): void {
  const scope = context.scope;
  const doc = container.ownerDocument;
  const target = resolveFeatureContentTarget(context, doc, supportsPath);
  const page = target.contentDocument;
  const pageUrl = target.expectedUrl;
  const hostUrl = doc.location.href;
  const hostRoot = doc.documentElement;
  const runtimeSignal = getSavedSearchNativeRuntimeSignal(pageUrl, page);
  const role = buildFeatureExclusionContext(pageUrl, page).role;
  const root = doc.createElement('div');
  root.className = 'nsp-rds-scope nsp-saved-search-native-actions';
  const style = doc.createElement('style');
  style.textContent = `
    .nsp-saved-search-native-actions { display: grid; gap: var(--nsp-rds-space-sm); min-width: 0; overflow-wrap: anywhere; }
    .nsp-saved-search-native-actions__commands { display: flex; flex-wrap: wrap; gap: var(--nsp-rds-space-sm); }
    .nsp-saved-search-native-actions iframe { width: 100%; height: min(50vh, 520px); box-sizing: border-box; border: 1px solid var(--nsp-rds-border-divider); }
  `;
  const description = doc.createElement('p');
  const notice = doc.createElement('p');
  const status = createRedwoodStatus(doc);
  const actions = doc.createElement('div');
  actions.className = 'nsp-saved-search-native-actions__commands';
  root.append(style, description, notice, actions, status.element);
  container.replaceChildren(root);
  let busy = false;
  let result: NativeActionResult | undefined;
  const labels: Array<() => void> = [];
  const buttons: HTMLButtonElement[] = [];
  const current = () => Boolean(scope && !scope.signal.aborted && runtimeSignal && !runtimeSignal.aborted
    && root.isConnected && container.contains(root) && doc.documentElement === hostRoot && doc.location.href === hostUrl
    && target.liveUrl() === pageUrl && getSavedSearchNativeRuntimeSignal(pageUrl, page) === runtimeSignal);
  const refresh = () => {
    if (scope?.signal.aborted) return;
    const blockReason = current() ? getSavedSearchNativeActionBlockReason(page, pageUrl) : 'inactive';
    description.textContent = t('savedSearchNativeActionsIntro', 'These explicit actions use NetSuite’s existing controls. Exporter and draft-editing preferences do not enable them.');
    notice.textContent = t('savedSearchNativeDraftLimit', 'Control and form continuity are checked, but the complete native search draft is not yet verified. Review your draft in NetSuite before using these actions.');
    labels.forEach((update) => update());
    buttons.forEach((button) => { button.disabled = busy || !current() || !canDelegateSavedSearchNativeAction(page, pageUrl); });
    status.element.setAttribute('aria-busy', String(busy || blockReason === 'busy'));
    status.setTone(result?.auditPending || result?.state === 'unknown' || blockReason === 'audit-unresolved' || blockReason === 'attempted' ? 'warning' : result?.state === 'blocked' ? 'danger' : 'neutral');
    status.setText(busy || blockReason === 'busy' ? t('savedSearchNativeChecking', 'Checking activation and native controls…')
      : result?.auditPending || blockReason === 'audit-unresolved' ? t('savedSearchNativeAuditUnresolved', 'The local audit outcome is unresolved. Do not repeat the action; review NetSuite and the audit log.')
      : result?.state === 'delegated' || result?.state === 'unknown' || blockReason === 'attempted'
        ? t('savedSearchNativeAttempted', 'Native action attempted; its completion is not observed. Review NetSuite. Reload the page before another delegation.')
        : result?.state === 'blocked' || !current()
          ? t('savedSearchNativeInactive', 'Action blocked: enable Native Saved Search Actions and Command Center, and reopen the tool on the current recognized page.')
          : !buttons.length ? t('savedSearchNativeUnavailable', 'No unambiguous supported native control or results link was found on this page.')
            : t('savedSearchNativeReady', 'No native action is performed until you choose a command.'));
  };
  const appendAction = (
    kind: NativeSavedSearchActionKind | 'results',
    label: () => string,
    prepare: () => { hash: string; isCurrent: () => boolean; dispatch: () => void } | undefined,
  ) => {
    const button = createRedwoodButton(doc, { label: label(), icon: 'external-link', variant: 'secondary' });
    button.dataset.testid = `saved-search-native-${kind}`;
    buttons.push(button);
    labels.push(() => setRedwoodButtonLabel(button, label()));
    scope?.listen(button, 'click', () => {
      if (busy || !current()) return;
      let evidence: ReturnType<typeof prepare>;
      try { evidence = prepare(); } catch { evidence = undefined; }
      if (!evidence) { result = { state: 'blocked' }; refresh(); return; }
      busy = true;
      helpers?.setBusy(true);
      refresh();
      void runSavedSearchNativeAction({ kind, document: page, pageUrl, signal: scope.signal,
        isCurrent: () => current() && evidence.isCurrent(), controlHash: evidence.hash, dispatch: evidence.dispatch,
      }).then((next) => { if (current()) result = next; }).catch(() => {
        if (current()) result = { state: 'unknown' };
      }).finally(() => {
        busy = false;
        helpers?.setBusy(false);
        refresh();
      });
    });
    actions.append(button);
  };
  for (const kind of ['preview', 'savePreview', 'create'] as const) {
    const control = findNativeSavedSearchAction(kind, page, pageUrl);
    if (!control) continue;
    const opening = captureNativeSavedSearchControl(control);
    if (kind === 'savePreview' && !isTrustedNativeSavePreviewForm(control, opening.form, pageUrl, page)) continue;
    const isControlCurrent = () => isNativeSavedSearchControlSnapshotCurrent(opening, kind, pageUrl, role, page, target.liveUrl);
    appendAction(kind, () => kind === 'create' ? t('savedSearchNativeCreate', 'Open native new Saved Search')
      : kind === 'savePreview' ? t('savedSearchNativeSavePreview', 'Delegate native Save & Preview')
        : t('savedSearchNativePreview', 'Run native preview'), () => {
      if (!isControlCurrent()) return undefined;
      const form = captureNativeSavedSearchFormEvidence(opening.form);
      return form ? { hash: sha256Hex(JSON.stringify([pageUrl, kind, form.hash, opening.formAttributes, opening.text])),
        isCurrent: () => isControlCurrent() && form.isCurrent(), dispatch: () => clickNativeSavedSearchAction(control) } : undefined;
    });
  }
  const results = findVisibleResultsLink(page, pageUrl);
  if (results) {
    const opening = captureNativeSavedSearchControl(results.anchor);
    appendAction('results', () => t('savedSearchNativeLoadResults', 'Load native results page'), () => {
      const stillCurrent = () => {
        const link = findVisibleResultsLink(page, pageUrl);
        const now = captureNativeSavedSearchControl(results.anchor);
        return results.anchor.isConnected && link?.anchor === results.anchor && link.url === results.url
          && now.href === opening.href && now.form === opening.form
          && buildFeatureExclusionContext(pageUrl, page).role === role;
      };
      if (!stillCurrent()) return undefined;
      return { hash: sha256Hex(results.url), isCurrent: stillCurrent, dispatch: () => {
        const frame = doc.createElement('iframe');
        frame.title = t('savedSearchVisibleResultsFrameTitle', 'Visible saved-search results preview');
        frame.src = results.url;
        root.append(frame);
        scope?.add(() => frame.remove());
        labels.push(() => { frame.title = t('savedSearchVisibleResultsFrameTitle', 'Visible saved-search results preview'); });
      } };
    });
  }
  if (scope) {
    scope.add(subscribeToLocale(refresh));
    scope.add(() => { root.remove(); helpers?.setBusy(false); });
    if (runtimeSignal) scope.listen(runtimeSignal, 'abort', refresh, { once: true });
  }
  refresh();
}

export default defineLifecycle({
  enable: activate, page: activate,
  action: (context) => { openWorkbench({ initialFeatureId: 'saved-search-native-actions', context }); },
  renderPanel: renderSavedSearchNativeActionsPanel,
});
