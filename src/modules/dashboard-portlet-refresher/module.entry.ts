import type { FeatureContext, FeaturePanelHelpers } from '../../platform/contracts';
import { defineLifecycle } from '../../platform/contracts';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { resolveNativeControlPage, watchNativeControlPage } from '../../core/netsuite/native-control-page';
import { createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { inspectionPanelCss } from '../../core/ui-kit/inspection-panel-styles';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { subscribeToLocale, t } from '../../ui/i18n';

const WIDGET_ID = 'nsp-dashboard-portlet-refresher';
const PORTLETS = '.ns-portlet, .uir-portlet, div[id^="portlet_"], div.portlet, div.ns-dashboard-portlet, table.portlet';
const OWNED = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot]';
export interface DashboardPortletInfo { buttonEl?: HTMLElement; id: string; portletEl: HTMLElement; title: string; }
interface DashboardState { paused: boolean; interval: number; next: number; requests: number; notify: Set<() => void>; toggle(): void; refresh(): number; dispose(): void; }
const states = new WeakMap<Document, DashboardState>();

export function isDashboardUrl(value: string): boolean {
  const url = resolveSameOriginNetSuiteHttpsUrl(value, value);
  return Boolean(url && url.pathname === '/app/center/card.nl');
}
function visible(element: HTMLElement): boolean {
  if (!element.isConnected || element.closest(OWNED + ', [hidden], [aria-hidden="true"]') || element.matches(':disabled, [aria-disabled="true"]')) return false;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const style = node.ownerDocument.defaultView?.getComputedStyle(node);
    if (style?.display === 'none' || style?.visibility === 'hidden') return false;
  }
  return true;
}
export function discoverDashboardPortlets(root: ParentNode = document): DashboardPortletInfo[] {
  return Array.from(root.querySelectorAll<HTMLElement>(PORTLETS)).filter((el) => !el.closest(OWNED)
    && !el.parentElement?.closest(PORTLETS)).map((el, i) => ({
    id: el.id || 'portlet-' + i, portletEl: el,
    title: el.querySelector('.ns-portlet-title, .portlet-title, h2, .portlethdr strong, .portlethdr span')?.textContent?.trim() || t('dashboardPortletUnnamed', 'Unnamed portlet'),
    buttonEl: Array.from(el.querySelectorAll<HTMLElement>('[data-action="refresh"]')).find(visible),
  }));
}
export function refreshSinglePortlet(portlet: DashboardPortletInfo, context: FeatureContext): boolean {
  const page = resolveNativeControlPage(context);
  if (!page || !isDashboardUrl(page.url) || portlet.portletEl.ownerDocument !== page.document
    || !visible(portlet.portletEl) || !portlet.buttonEl || !visible(portlet.buttonEl)
    || !portlet.portletEl.contains(portlet.buttonEl)
    || !portlet.buttonEl.matches('[data-action="refresh"]')) return false;
  portlet.buttonEl.click();
  return true; // Dispatch only; the native asynchronous result is not observable here.
}
function installDashboard(context: FeatureContext): () => void {
  let current: Document | undefined;
  let disposeState: (() => void) | undefined;
  const stop = watchNativeControlPage(context, 'dashboard-portlet-refresher', (page) => {
    const next = page && isDashboardUrl(page.url) ? page.document : undefined;
    if (next === current) return;
    disposeState?.(); disposeState = undefined; current = next;
    if (!page || !next) return;
    const scope = new LifecycleScope();
    let timerScope: LifecycleScope | undefined;
    const configured = Number(context.settings?.intervalSeconds ?? 60);
    const state: DashboardState = {
      paused: true, interval: Number.isFinite(configured) ? Math.max(15, Math.min(3600, Math.round(configured))) : 60,
      next: 0, requests: 0, notify: new Set(),
      refresh() {
        if (scope.signal.aborted || resolveNativeControlPage(context)?.document !== page.document) return 0;
        let count = 0;
        for (const portlet of discoverDashboardPortlets(page.document)) if (refreshSinglePortlet(portlet, context)) count++;
        state.requests = count; state.next = Date.now() + state.interval * 1000;
        state.notify.forEach((notify) => notify()); return count;
      },
      toggle() {
        if (scope.signal.aborted) return;
        state.paused = !state.paused;
        if (timerScope) { void timerScope.dispose(); timerScope = undefined; }
        state.next = Date.now() + state.interval * 1000;
        if (!state.paused) {
          timerScope = new LifecycleScope();
          timerScope.interval(() => {
            if (scope.signal.aborted || resolveNativeControlPage(context)?.document !== page.document) { state.dispose(); return; }
            if (Date.now() >= state.next && page.document.visibilityState !== 'hidden') state.refresh();
            state.notify.forEach((notify) => notify());
          }, 1000);
        }
        state.notify.forEach((notify) => notify());
      },
      dispose() { void scope.dispose(); },
    };
    states.get(page.document)?.dispose(); states.set(page.document, state);
    scope.add(() => { if (timerScope) void timerScope.dispose(); state.notify.clear(); if (states.get(page.document) === state) states.delete(page.document); });
    if (context.settings?.showCountdown !== false) {
      const anchor = page.document.getElementById('ns-dashboard-heading-panel');
      if (anchor && !anchor.querySelector('#' + WIDGET_ID)) {
        const host = page.document.createElement('span'); host.id = WIDGET_ID; host.dataset.nspInjected = 'dashboard-portlet-refresher';
        const shadow = host.attachShadow({ mode: 'open' });
        const root = page.document.createElement('span'); root.className = 'nsp-rds-scope nsp-inspection-panel__toolbar';
        const style = page.document.createElement('style'); style.textContent = inspectionPanelCss;
        const status = page.document.createElement('span');
        const toggle = createRedwoodButton(page.document, { icon: 'timer', label: '', variant: 'ghost' });
        const refresh = createRedwoodButton(page.document, { icon: 'refresh', label: '', variant: 'ghost' });
        const update = () => {
          status.textContent = state.paused ? t('dashboardPortletPaused', 'Automatic refresh paused') : t('dashboardPortletNext', 'Next refresh in') + ' ' + Math.max(0, Math.ceil((state.next - Date.now()) / 1000)) + 's';
          setRedwoodButtonLabel(toggle, state.paused ? t('dashboardPortletStart', 'Start automatic refresh') : t('dashboardPortletPause', 'Pause automatic refresh'));
          setRedwoodButtonLabel(refresh, t('dashboardPortletRefresh', 'Refresh visible portlets'));
        };
        scope.listen(toggle, 'click', () => state.toggle()); scope.listen(refresh, 'click', () => state.refresh());
        state.notify.add(update); scope.add(subscribeToLocale(update));
        root.append(status, toggle, refresh); shadow.append(style, root); anchor.append(host); scope.trackNode(host); update();
      }
    }
    disposeState = state.dispose;
  });
  return () => { stop(); disposeState?.(); };
}
export function renderDashboardPortletRefresherPanel(container: HTMLElement, context: FeatureContext, helpers?: FeaturePanelHelpers): void {
  const doc = container.ownerDocument;
  const root = doc.createElement('section'); root.className = 'nsp-rds-scope nsp-inspection-panel';
  const style = doc.createElement('style'); style.textContent = inspectionPanelCss;
  const note = doc.createElement('p'); note.className = 'nsp-inspection-panel__muted';
  const actions = doc.createElement('div'); actions.className = 'nsp-inspection-panel__toolbar';
  const list = doc.createElement('div'); list.className = 'nsp-inspection-panel__detail';
  const status = createRedwoodStatus(doc);
  const refresh = createRedwoodButton(doc, { icon: 'refresh', label: '', variant: 'ghost', className: 'nsp-portlet-refresh-all-btn' });
  const toggle = createRedwoodButton(doc, { icon: 'timer', label: '', variant: 'ghost' });
  actions.append(refresh, toggle); root.append(style, note, actions, list, status.element); container.replaceChildren(root);
  const session = createInspectionPanelSession(root, context, 'dashboard-portlet-refresher', () => {
    refresh.disabled = true; toggle.disabled = true; list.replaceChildren();
    status.setText(t('dashboardPortletStale', 'Dashboard changed. Reopen this tool.'));
  });
  const page = resolveNativeControlPage(context);
  const state = page && isDashboardUrl(page.url) ? states.get(page.document) : undefined;
  const rowLabels: HTMLButtonElement[] = [];
  const update = () => {
    setRedwoodButtonLabel(refresh, t('dashboardPortletRefresh', 'Refresh visible portlets'));
    setRedwoodButtonLabel(toggle, !state || state.paused ? t('dashboardPortletStart', 'Start automatic refresh') : t('dashboardPortletPause', 'Pause automatic refresh'));
    note.textContent = t('dashboardPortletScope', 'Refreshing may execute native or custom portlet code. Nothing starts automatically. Only visible, recognized refresh controls are targeted; completion is not verified.');
    refresh.disabled = !page || !isDashboardUrl(page.url); toggle.disabled = !state;
    if (!page || !isDashboardUrl(page.url)) status.setText(t('dashboardPortletUnsupported', 'Open a recognized native dashboard to use this tool.'));
    else status.setText(state?.paused === false ? t('dashboardPortletRunning', 'Automatic refresh running') : t('dashboardPortletPaused', 'Automatic refresh paused'));
  };
  const draw = () => {
    list.replaceChildren(); rowLabels.length = 0;
    if (!page || !isDashboardUrl(page.url)) return;
    for (const portlet of discoverDashboardPortlets(page.document)) {
      const row = doc.createElement('article'); row.className = 'nsp-inspection-panel__toolbar';
      const title = doc.createElement('strong'); title.textContent = portlet.title;
      const button = createRedwoodButton(doc, { icon: 'refresh', label: t('dashboardPortletSingle', 'Refresh portlet'), variant: 'ghost', disabled: !portlet.buttonEl, className: 'nsp-portlet-refresh-btn' });
      rowLabels.push(button);
      button.addEventListener('click', () => {
        if (!session.isCurrent()) return;
        status.setText(refreshSinglePortlet(portlet, context) ? t('dashboardPortletRequested', 'Refresh requested; native completion is not verified.') : t('dashboardPortletUnavailable', 'Portlet is hidden, replaced or unavailable. Reopen this tool.'));
      });
      row.append(title, button); list.append(row);
    }
    if (!list.childElementCount) list.textContent = t('dashboardPortletEmpty', 'No recognized native portlets on this page.');
  };
  session.scope.listen(toggle, 'click', () => { if (session.isCurrent()) state?.toggle(); });
  session.scope.listen(refresh, 'click', () => {
    if (!session.isCurrent() || !page) return;
    if (state) state.refresh();
    else for (const portlet of discoverDashboardPortlets(page.document)) refreshSinglePortlet(portlet, context);
    status.setText(t('dashboardPortletRequested', 'Refresh requested; native completion is not verified.')); draw();
    helpers?.setStatus({ text: status.element.textContent ?? '', tone: 'neutral' });
  });
  state?.notify.add(update); session.scope.add(() => { state?.notify.delete(update); });
  session.scope.add(subscribeToLocale(() => {
    if (!session.isCurrent()) return;
    update(); rowLabels.forEach((button) => setRedwoodButtonLabel(button, t('dashboardPortletSingle', 'Refresh portlet')));
  })); update(); draw();
}
export default defineLifecycle({
  enable: installDashboard, page: installDashboard,
  action: (context) => { openWorkbench({ initialFeatureId: 'dashboard-portlet-refresher', context }); },
  renderPanel: renderDashboardPortletRefresherPanel,
});
