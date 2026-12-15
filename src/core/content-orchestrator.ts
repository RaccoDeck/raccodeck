import { getBrowserSupport, isFeatureSupported } from './browser/capabilities';
import { contentFeatureRegistry } from './content-feature-registry';
import type { FeatureActivationConsentPrompt } from './feature-activation-service';
import type { FeatureContext, FeatureEntry } from './feature-contract';
import { notifyFeatureDeactivated } from './feature-lifecycle-events';
import { resolveFeatureLaunch } from './feature-launch-service';
import { canRunInFrame, type FrameContext } from './frame-support';
import { loadFeatureEntry } from './feature-loader';
import { LifecycleScope } from './lifecycle-scope';
import { matchesWebExtensionMatchPattern } from './netsuite/hosts';
import { resolveNetSuiteUiAdapter } from './netsuite/ui-adapter';
import { evaluateNetSuiteUiCompatibility } from './netsuite/ui-support';
import {
  getFeatureSettings,
  getFeaturePreferencesSnapshot,
  getFeatureToggles,
  getResolvedFeatureSettings,
  isFeatureEnabled,
} from './storage/feature-toggles';
import {
  buildFeatureExclusionContext,
  evaluateFeatureExclusion,
  FEATURE_EXCLUSION_POLICY_SETTING_KEY,
  parseFeatureExclusionPolicyJson,
  ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID,
  type FeatureExclusionContext,
  type FeatureExclusionPolicy,
} from './storage/feature-exclusions';
import { safeExecute } from './utils/async';
import { getFeatureRuntimeSnapshot, reportFeatureState, type FeatureStateReason } from '../platform/runtime/feature-state';
import { resolveNetSuitePageContext } from '../platform/netsuite/page-context';
import { getContainingFrameGeneration, getDocumentGeneration } from './navigation/location-change-watcher';
import { deferAfterNativeControlEvent } from './netsuite/native-control-page';
import { hasPendingRecordEditSave } from './netsuite/record-edit-and-save';

interface ActiveContentFeature {
  featureId: string;
  enableScope: LifecycleScope;
  pageScope?: LifecycleScope;
  entry: FeatureEntry;
  enableContext: FeatureContext;
  retired?: boolean;
  disposal?: Promise<void>;
  teardown?: Promise<void>;
}

const activeContentFeatures = new Map<string, ActiveContentFeature>();
const pendingContentScopes = new Map<LifecycleScope, { owner: ActiveContentFeature; phase: 'enable' | 'page' | 'manual' }>();
const retiredContentFeatures = new Set<ActiveContentFeature>();
const featurePolicyEpochs = new Map<string, number>();
let navigationEpoch = 0;
let latestContentTarget: ContentTarget | undefined;
const topFrameContext: FrameContext = { isTopFrame: true };
let contentOperationQueue: Promise<unknown> = Promise.resolve();
let contentInvalidationCleanup: Promise<void> | undefined;
let contentPolicyRevision = 0;
const contentRequests = new Set<AbortController>();
const policyWaitingRequests = new Set<AbortController>();
const pendingEntryScopes = new Map<LifecycleScope, string>();
let contentRuntimeInvalidated = false;
let contentRuntimeSuspended = false;
let featureLaunchGeneration = 0;
let latestFeatureLaunchIntent: Readonly<FeatureLaunchIntent> = Object.freeze({
  featureId: '',
  generation: 0,
  pending: false,
});

export interface FeatureLaunchIntent {
  featureId: string;
  generation: number;
  pending: boolean;
}

export function getLatestFeatureLaunchIntent(): Readonly<FeatureLaunchIntent> {
  return latestFeatureLaunchIntent;
}

function invalidateContentPolicy(): void {
  contentPolicyRevision += 1;
}

function cancelContentRequests(): void {
  for (const controller of contentRequests) controller.abort();
  contentRequests.clear();
}

interface ContentTarget {
  url: string;
  liveUrl: string;
  isTopFrame: boolean;
  hostDocument: Document;
  hostRoot: HTMLElement;
  contentDocument: Document;
  contentRoot: HTMLElement;
  targetDocument: Document | undefined;
  contentUrl: string | undefined;
  relationship: string;
  frameElement: Element | null;
  frameGeneration: number;
  hostBody: HTMLElement;
  contentBody: HTMLElement;
  hostGeneration: number;
  contentGeneration: number;
  embeddedFrameCount: number;
}

interface ContentRequest {
  url: string;
  frame: FrameContext;
  target: ContentTarget;
  navigationEpoch: number;
  policyEpochs: ReadonlyMap<string, number>;
  controller: AbortController;
}

function captureContentTarget(url: string, frame: FrameContext): ContentTarget {
  const pageContext = resolveNetSuitePageContext(document, { hostUrl: url });
  const adapter = resolveNetSuiteUiAdapter(document, pageContext);
  const hostDocument = adapter.hostDocument;
  const contentDocument = adapter.contentDocument;
  let frameElement: Element | null = null;
  try { frameElement = contentDocument.defaultView?.frameElement ?? null; } catch { /* Inaccessible frame is not an invented target. */ }
  if (!frameElement && contentDocument !== hostDocument) {
    const frames = [...hostDocument.querySelectorAll<HTMLIFrameElement>('iframe#classicIframe')];
    if (frames.length === 1 && frames[0].contentDocument === contentDocument) frameElement = frames[0];
  }
  return {
    url, liveUrl: location.href, isTopFrame: frame.isTopFrame,
    hostDocument, hostRoot: hostDocument.documentElement,
    contentDocument, contentRoot: contentDocument.documentElement,
    targetDocument: pageContext.targetDocument,
    contentUrl: pageContext.transport.contentUrl,
    relationship: pageContext.transport.relationship,
    frameElement,
    frameGeneration: getContainingFrameGeneration(frameElement),
    hostBody: hostDocument.body, contentBody: contentDocument.body,
    hostGeneration: getDocumentGeneration(hostDocument), contentGeneration: getDocumentGeneration(contentDocument),
    embeddedFrameCount: hostDocument.querySelectorAll('iframe#classicIframe').length,
  };
}

function sameContentTarget(left: ContentTarget, right: ContentTarget): boolean {
  return left.url === right.url && left.liveUrl === right.liveUrl
    && left.isTopFrame === right.isTopFrame
    && left.hostDocument === right.hostDocument && left.hostRoot === right.hostRoot
    && left.contentDocument === right.contentDocument && left.contentRoot === right.contentRoot
    && left.targetDocument === right.targetDocument && left.contentUrl === right.contentUrl
    && left.relationship === right.relationship && left.frameElement === right.frameElement
    && left.frameGeneration === right.frameGeneration
    && left.hostBody === right.hostBody && left.contentBody === right.contentBody
    && left.hostGeneration === right.hostGeneration && left.contentGeneration === right.contentGeneration
    && left.embeddedFrameCount === right.embeddedFrameCount;
}

function captureContentRequest(url: string, frame: FrameContext): ContentRequest {
  const controller = new AbortController(); contentRequests.add(controller);
  return { url, frame, target: captureContentTarget(url, frame), navigationEpoch,
    policyEpochs: new Map(contentFeatureRegistry.map((feature) => [feature.id, featurePolicyEpochs.get(feature.id) ?? 0])), controller };
}

function isContentRequestCurrent(request: ContentRequest, featureId?: string): boolean {
  return !contentRuntimeInvalidated && !contentRuntimeSuspended && !request.controller.signal.aborted && request.navigationEpoch === navigationEpoch
    && (!featureId || request.policyEpochs.get(featureId) === (featurePolicyEpochs.get(featureId) ?? 0))
    && document === request.target.hostDocument
    && document.documentElement === request.target.hostRoot
    && location.href === request.target.liveUrl;
}

function waitForContentRequest<T>(request: ContentRequest, operation: PromiseLike<T> | T, scope?: LifecycleScope): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const signals = [request.controller.signal, ...(scope ? [scope.signal] : [])];
    if (!scope) policyWaitingRequests.add(request.controller);
    const remove = () => { policyWaitingRequests.delete(request.controller); signals.forEach(signal => signal.removeEventListener('abort', abort)); };
    const abort = () => { remove(); reject(new DOMException('Content request retired', 'AbortError')); };
    signals.forEach(signal => signal.addEventListener('abort', abort, { once: true }));
    Promise.resolve(operation).then(value => {
      remove(); if (signals.some(signal => signal.aborted) || !revalidateContentRequestTarget(request)) abort(); else resolve(value);
    }, error => { remove(); reject(error); });
    if (signals.some(signal => signal.aborted) || !revalidateContentRequestTarget(request)) abort();
  });
}

async function loadContentEntry(request: ContentRequest, feature: (typeof contentFeatureRegistry)[number]): Promise<FeatureEntry> {
  const scope = new LifecycleScope(); pendingEntryScopes.set(scope, feature.id);
  try { return await waitForContentRequest(request, loadFeatureEntry(feature), scope); }
  finally { pendingEntryScopes.delete(scope); await scope.dispose(); }
}

function reconcileContentRequest(request: ContentRequest, changedFeatureIds?: readonly string[]): Promise<void> {
  return reconcileContentFeatures(request, changedFeatureIds).catch(error => {
    if (isContentRequestCurrent(request)) throw error;
  }).finally(() => contentRequests.delete(request.controller));
}

function reportSuccessfulInitialization(featureId: string): void {
  // Modules may have reported an actual unavailable/retired state themselves.
  const current = getFeatureRuntimeSnapshot().features.find(state => state.featureId === featureId);
  if (current?.state === 'starting') reportFeatureState(featureId, true, 'running');
}

function revalidateContentRequestTarget(request: ContentRequest, featureId?: string): boolean {
  if (!isContentRequestCurrent(request, featureId)) return false;
  if (sameContentTarget(request.target, captureContentTarget(request.url, request.frame))) return true;
  // Hydration can change the child document before the navigation watcher runs.
  request.controller.abort();
  return false;
}

function updateContentTarget(url: string, frame: FrameContext): boolean {
  const target = captureContentTarget(url, frame);
  const boundaryChanged = Boolean(latestContentTarget && !sameContentTarget(latestContentTarget, target));
  if (boundaryChanged) {
    navigationEpoch += 1;
    cancelContentRequests();
    const pendingOwners = new Set(pendingContentScopes.values());
    for (const pending of pendingOwners) {
      if (pending.phase !== 'page') retireContentFeature(pending.owner);
    }
    for (const state of activeContentFeatures.values()) {
      if (state.pageScope) {
        void state.pageScope.dispose();
        notifyFeatureDeactivated(state.featureId);
        reportContentRetirement(state.featureId);
      }
    }
  }
  latestContentTarget = target;
  return boundaryChanged;
}

function reportContentRetirement(featureId: string): void {
  const previous = getFeatureRuntimeSnapshot().features.find((state) => state.featureId === featureId);
  if (previous) reportFeatureState(featureId, previous.requestedEnabled, 'blocked', 'runtime-disposed');
}

function retireContentFeature(state: ActiveContentFeature): void {
  if (state.retired) return;
  state.retired = true;
  retiredContentFeatures.add(state);
  // Start both disposals before awaiting either: a suspended page cleanup must
  // never leave the enable scope's fetch/listeners authorized.
  const pageDisposal = state.pageScope?.dispose();
  const enableDisposal = state.enableScope.dispose();
  state.disposal = Promise.all([pageDisposal, enableDisposal]).then(() => undefined);
  notifyFeatureDeactivated(state.featureId);
  reportContentRetirement(state.featureId);
}

function retireAffectedContentFeatures(affected?: ReadonlySet<string>): void {
  for (const [scope, id] of pendingEntryScopes) if (!affected || affected.has(id)) void scope.dispose();
  // A pending policy read has no feature owner yet. Retire its stale snapshot;
  // preserve a currently initializing unrelated feature and its exact scope.
  for (const controller of policyWaitingRequests) controller.abort();
  const owners = new Set([...activeContentFeatures.values(), ...Array.from(pendingContentScopes.values(), (pending) => pending.owner)]);
  for (const state of owners) if (!affected || affected.has(state.featureId)) retireContentFeature(state);
  for (const feature of contentFeatureRegistry) {
    if (!affected || affected.has(feature.id)) {
      featurePolicyEpochs.set(feature.id, (featurePolicyEpochs.get(feature.id) ?? 0) + 1);
      const previous = getFeatureRuntimeSnapshot().features.find((state) => state.featureId === feature.id);
      if (previous?.state === 'starting' || previous?.state === 'running') reportContentRetirement(feature.id);
    }
  }
}

async function drainRetiredContentFeatures(): Promise<void> {
  for (const state of Array.from(retiredContentFeatures)) {
    const feature = contentFeatureRegistry.find((candidate) => candidate.id === state.featureId);
    if (feature) await disableContentFeature(feature, state, state.enableContext.url,
      state.enableContext.frame ?? topFrameContext, {});
  }
}

function enqueueContentOperation<T>(operation: () => Promise<T>): Promise<T> {
  const result = contentOperationQueue.then(operation, operation);
  contentOperationQueue = result.catch(() => undefined);
  return result;
}

function matchesFeatureUrl(feature: { matchPatterns?: readonly string[] }, url: string): boolean {
  if (!feature.matchPatterns?.length) return true;
  return feature.matchPatterns.some((pattern) => matchesWebExtensionMatchPattern(pattern, url));
}

function requiresContentLifecycle(
  feature: Pick<(typeof contentFeatureRegistry)[number], 'contentLifecycle' | 'type'>,
): boolean {
  return feature.type === 'auto' || feature.contentLifecycle === true;
}

function areRequiredFeaturesEnabled(
  feature: (typeof contentFeatureRegistry)[number],
  toggles: Awaited<ReturnType<typeof getFeatureToggles>>,
): boolean {
  const visited = new Set<string>();
  const visit = (featureId: string): boolean => {
    if (visited.has(featureId)) return true;
    visited.add(featureId);
    const dependency = contentFeatureRegistry.find(
      (candidate) => candidate.id === featureId,
    );
    if (!dependency) return false;
    if (!isFeatureEnabled(dependency, toggles)) return false;
    return (
      dependency.requiredFeatureIds?.every((dependencyId) =>
        visit(dependencyId),
      ) ?? true
    );
  };
  return feature.requiredFeatureIds?.every((featureId) => visit(featureId)) ?? true;
}

function getActiveFeatureExclusionPolicy(
  toggles: Awaited<ReturnType<typeof getFeatureToggles>>,
  settings: Awaited<ReturnType<typeof getFeatureSettings>>,
): FeatureExclusionPolicy | undefined {
  const controller = contentFeatureRegistry.find((feature) => feature.id === ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID);
  if (!controller) return undefined;
  if (!isFeatureEnabled(controller, toggles)) return undefined;
  return parseFeatureExclusionPolicyJson(settings[ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID]?.[FEATURE_EXCLUSION_POLICY_SETTING_KEY]).policy;
}

function isExcludedByActivePolicy(
  featureId: string,
  policy: FeatureExclusionPolicy | undefined,
  context: FeatureExclusionContext | undefined,
): ReturnType<typeof evaluateFeatureExclusion> {
  if (!policy || !context || featureId === ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID) return { excluded: false };
  return evaluateFeatureExclusion(featureId, policy, context);
}

function buildFeatureContext(
  feature: (typeof contentFeatureRegistry)[number],
  url: string,
  frame: FrameContext,
  settings: Awaited<ReturnType<typeof getFeatureSettings>>,
  scope: LifecycleScope,
  uiAdapter = resolveNetSuiteUiAdapter(document),
  pageContext = resolveNetSuitePageContext(document, { hostUrl: url }),
) {
  return {
    url,
    frame,
    manifest: feature,
    scope,
    settings: getResolvedFeatureSettings(feature, settings),
    uiAdapter,
    pageContext,
    reportState: scopedStateReporter(feature.id, scope),
  };
}

function scopedStateReporter(featureId: string, scope: LifecycleScope): NonNullable<FeatureContext['reportState']> {
  return (state, reason) => {
    if (!contentRuntimeInvalidated && !contentRuntimeSuspended && !scope.signal.aborted) reportFeatureState(featureId, true, state, reason);
  };
}

async function disableContentFeature(
  feature: (typeof contentFeatureRegistry)[number],
  state: ActiveContentFeature,
  _url: string,
  _frame: FrameContext,
  _settings: Awaited<ReturnType<typeof getFeatureSettings>>,
): Promise<void> {
  if (state.teardown) return state.teardown;
  retireContentFeature(state);
  state.teardown = (async () => {
    await state.disposal;
    if (!contentRuntimeInvalidated) {
      await safeExecute(async () => state.entry.onDisable?.(state.enableContext), undefined);
    }
  })().finally(() => {
    retiredContentFeatures.delete(state);
    if (activeContentFeatures.get(feature.id) === state) activeContentFeatures.delete(feature.id);
  });
  return state.teardown;
}

function resolveAffectedContentFeatureIds(
  changedFeatureIds: readonly string[] | undefined,
): ReadonlySet<string> | undefined {
  if (!changedFeatureIds?.length) return undefined;

  const affected = new Set(changedFeatureIds);
  // A change to the exclusion controller can change the launch policy of any
  // content feature, so it deliberately keeps the full reconciliation path.
  if (affected.has(ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID)) return undefined;

  // A dependency toggle also changes the eligibility of each dependant. Walk
  // transitively so a targeted update never leaves a dependant running.
  let added = true;
  while (added) {
    added = false;
    for (const feature of contentFeatureRegistry) {
      if (
        !affected.has(feature.id) &&
        feature.requiredFeatureIds?.some((featureId) => affected.has(featureId))
      ) {
        affected.add(feature.id);
        added = true;
      }
    }
  }
  return affected;
}

async function reconcileContentFeatures(
  request: ContentRequest,
  changedFeatureIds?: readonly string[],
): Promise<void> {
  const { url, frame } = request;
  // Retired owners must finish even if a newer request superseded this one.
  await drainRetiredContentFeatures();
  if (!revalidateContentRequestTarget(request)) return;
  if (contentRuntimeInvalidated) return;
  const browserSupport = await waitForContentRequest(request, getBrowserSupport());
  if (!revalidateContentRequestTarget(request)) return;
  let preferences: Awaited<ReturnType<typeof getFeaturePreferencesSnapshot>>;
  try {
    preferences = await waitForContentRequest(request, getFeaturePreferencesSnapshot(() => revalidateContentRequestTarget(request)));
  } catch (error) {
    if (revalidateContentRequestTarget(request)) {
      // A failed full snapshot also invalidates owners outside a targeted update.
      // Revoke synchronously; a stale read must never retire a newer generation.
      invalidateContentPolicy();
      retireAffectedContentFeatures();
    }
    throw error;
  }
  if (!revalidateContentRequestTarget(request)) return;
  const { toggles, settings } = preferences;
  const exclusionPolicy = getActiveFeatureExclusionPolicy(toggles, settings);
  const exclusionContext = exclusionPolicy ? buildFeatureExclusionContext(url, document) : undefined;
  const pageContext = resolveNetSuitePageContext(document, { hostUrl: url });
  const uiAdapter = resolveNetSuiteUiAdapter(document, pageContext);
  // One policy snapshot per reconciliation, not a DOM rescan per feature/capability.
  // The live adapter remains available to module operations and refreshes on read.
  const pageCapabilities = uiAdapter.capabilities;
  const compatibilityContext = {
    mode: uiAdapter.mode,
    contentMode: uiAdapter.contentMode,
    supports: (capability: Parameters<typeof uiAdapter.supports>[0]) => pageCapabilities.has(capability),
  };

  const affectedFeatureIds = resolveAffectedContentFeatureIds(changedFeatureIds);
  for (const feature of contentFeatureRegistry) {
    if (affectedFeatureIds && !affectedFeatureIds.has(feature.id)) continue;
    if (contentRuntimeInvalidated) return;
    if (!revalidateContentRequestTarget(request)) return;
    let activeState = activeContentFeatures.get(feature.id);
    if (activeState?.retired || activeState?.enableScope.signal.aborted) {
      await disableContentFeature(feature, activeState, url, frame, settings);
      activeState = undefined;
      if (!revalidateContentRequestTarget(request, feature.id)) continue;
    }
    if (!revalidateContentRequestTarget(request, feature.id)) continue;
    const needsLifecycle = requiresContentLifecycle(feature);
    // Most manual features render only after an explicit action. Avoid loading
    // their entry chunks merely because "enable all" is active on this page.
    // A previously launched feature still flows through this branch so toggle
    // changes and navigation dispose its scope and any injected DOM.
    const exclusion = isExcludedByActivePolicy(feature.id, exclusionPolicy, exclusionContext);
    const hasPendingContinuation = feature.id === 'save-and-edit-button' && hasPendingRecordEditSave(document);
    const requestedEnabled = hasPendingContinuation || isFeatureEnabled(feature, toggles);
    const reason: FeatureStateReason | undefined = !requestedEnabled ? 'preference-disabled'
      : !areRequiredFeaturesEnabled(feature, toggles) ? 'dependency-disabled'
      : exclusion.excluded ? 'excluded-by-policy'
      : !matchesFeatureUrl(feature, url) ? 'route-unmatched'
      : !canRunInFrame(feature, frame) || request.target.embeddedFrameCount > 1 ? 'frame-unavailable'
      : !isFeatureSupported(feature.browserSupport, browserSupport) ? 'browser-unavailable'
      : !evaluateNetSuiteUiCompatibility(feature, compatibilityContext).allowed ? 'ui-unavailable'
      : undefined;
    if (reason) reportFeatureState(feature.id, requestedEnabled, !requestedEnabled ? 'disabled'
      : reason === 'route-unmatched' || reason === 'frame-unavailable' || reason === 'ui-unavailable' ? 'not-applicable' : 'blocked', reason);
    if (!needsLifecycle && !activeState) {
      if (!reason) reportFeatureState(feature.id, true, 'ready', 'awaiting-action');
      continue;
    }
    const shouldRun = needsLifecycle && !reason;
    if (!shouldRun && activeState) {
      await disableContentFeature(feature, activeState, url, frame, settings);
      if (!reason && isContentRequestCurrent(request, feature.id)) reportFeatureState(feature.id, true, 'ready', 'awaiting-action');
      continue;
    }
    if (!shouldRun) continue;

    let state = activeState;
    if (!state) {
      let entry: FeatureEntry;
      reportFeatureState(feature.id, true, 'starting');
      try {
        entry = await loadContentEntry(request, feature);
      } catch (error) {
        const cancelled = (error instanceof DOMException && error.name === 'AbortError') || !revalidateContentRequestTarget(request, feature.id);
        if (!revalidateContentRequestTarget(request)) return;
        if (!cancelled && revalidateContentRequestTarget(request, feature.id)) {
          console.warn(`[content-orchestrator] failed to load entry for ${feature.id}`, error);
          reportFeatureState(feature.id, true, 'error', 'load-failed');
        }
        continue;
      }
      if (!revalidateContentRequestTarget(request, feature.id)) continue;
      const enableScope = new LifecycleScope();
      const enableContext = buildFeatureContext(
        feature,
        url,
        frame,
        settings,
        enableScope,
        uiAdapter,
        pageContext,
      );
      const owner: ActiveContentFeature = { featureId: feature.id, enableScope, entry, enableContext };
      pendingContentScopes.set(enableScope, { owner, phase: 'enable' });
      try {
        await waitForContentRequest(request, entry.onEnable?.(enableContext), enableScope);
        pendingContentScopes.delete(enableScope);
        if (enableScope.signal.aborted || !revalidateContentRequestTarget(request, feature.id)) {
          await disableContentFeature(feature, owner, url, frame, settings);
          continue;
        }
        state = owner;
        activeContentFeatures.set(feature.id, state);
        reportSuccessfulInitialization(feature.id);
      } catch (error) {
        pendingContentScopes.delete(enableScope);
        const cancelled = enableScope.signal.aborted || (error instanceof DOMException && error.name === 'AbortError') || !revalidateContentRequestTarget(request, feature.id);
        await disableContentFeature(feature, owner, url, frame, settings);
        if (!revalidateContentRequestTarget(request)) return;
        if (!cancelled && revalidateContentRequestTarget(request, feature.id)) {
          console.error(`[content-orchestrator] failed to enable ${feature.id}`, error);
          reportFeatureState(feature.id, true, 'error', 'enable-failed');
        }
        continue;
      }
    }

    if (feature.type === 'auto' || feature.contentLifecycle === true) {
      await state.pageScope?.dispose();
      if (state.retired || state.enableScope.signal.aborted || !revalidateContentRequestTarget(request, feature.id)) continue;
      const pageScope = new LifecycleScope();
      state.pageScope = pageScope;
      pendingContentScopes.set(pageScope, { owner: state, phase: 'page' });
      try {
        const entry = await waitForContentRequest(request, loadFeatureEntry(feature), pageScope);
        if (pageScope.signal.aborted || !revalidateContentRequestTarget(request, feature.id)) {
          await pageScope.dispose();
          if (state.pageScope === pageScope) state.pageScope = undefined;
          continue;
        }
        reportFeatureState(feature.id, true, 'starting');
        await waitForContentRequest(request, entry.onPageLoad?.(buildFeatureContext(feature, url, frame, settings, pageScope, uiAdapter, pageContext)), pageScope);
        if (pageScope.signal.aborted || !revalidateContentRequestTarget(request, feature.id)) {
          await pageScope.dispose();
          if (state.pageScope === pageScope) state.pageScope = undefined;
          continue;
        }
        reportSuccessfulInitialization(feature.id);
      } catch (error) {
        const cancelled = pageScope.signal.aborted || (error instanceof DOMException && error.name === 'AbortError') || !revalidateContentRequestTarget(request, feature.id);
        await pageScope.dispose();
        if (state.pageScope === pageScope) state.pageScope = undefined;
        if (!revalidateContentRequestTarget(request)) return;
        if (!cancelled && revalidateContentRequestTarget(request, feature.id)) {
          console.warn(`[content-orchestrator] failed onPageLoad for ${feature.id}`, error);
          reportFeatureState(feature.id, true, 'error', 'page-failed');
        }
      } finally {
        pendingContentScopes.delete(pageScope);
      }
    }
  }
  await drainRetiredContentFeatures();
}

async function disableActiveContentFeaturesNow(url: string, frame: FrameContext, epoch: number): Promise<number> {
  if (contentRuntimeInvalidated || contentRuntimeSuspended || epoch !== navigationEpoch) return 0;
  const settings = await getFeatureSettings();
  if (contentRuntimeInvalidated || contentRuntimeSuspended || epoch !== navigationEpoch) return 0;
  const activeFeatureIds = Array.from(activeContentFeatures.keys());
  let disabled = 0;

  for (const featureId of activeFeatureIds) {
    const feature = contentFeatureRegistry.find((candidate) => candidate.id === featureId);
    if (!feature) {
      const state = activeContentFeatures.get(featureId);
      notifyFeatureDeactivated(featureId);
      await state?.pageScope?.dispose();
      await state?.enableScope.dispose();
      activeContentFeatures.delete(featureId);
      reportFeatureState(featureId, true, 'blocked', 'runtime-disposed');
      continue;
    }
    const state = activeContentFeatures.get(featureId);
    if (!state) continue;
    await disableContentFeature(feature, state, url, frame, settings);
    reportFeatureState(featureId, true, 'blocked', 'runtime-disposed');
    disabled += 1;
  }
  return disabled;
}

export function disableActiveContentFeatures(url: string, frame = topFrameContext): Promise<number> {
  if (contentRuntimeInvalidated) return Promise.resolve(0);
  invalidateContentPolicy();
  cancelContentRequests();
  retireAffectedContentFeatures();
  const epoch = navigationEpoch;
  return enqueueContentOperation(() => disableActiveContentFeaturesNow(url, frame, epoch));
}

/** Revoke the departing page before any storage read or queued hook can finish. */
export function suspendContentFeaturesForPageHide(): void {
  if (contentRuntimeInvalidated || contentRuntimeSuspended) return;
  contentRuntimeSuspended = true;
  navigationEpoch += 1;
  invalidateContentPolicy();
  featureLaunchGeneration += 1;
  latestFeatureLaunchIntent = Object.freeze({ featureId: '', generation: featureLaunchGeneration, pending: false });
  retireAffectedContentFeatures();
}

/** Fresh policy/target reconciliation, without replaying former manual launches. */
export function resumeContentFeaturesAfterPageShow(
  url: string,
  frame = topFrameContext,
  options: { reconcile?: boolean } = {},
): Promise<void> {
  if (contentRuntimeInvalidated || !contentRuntimeSuspended) return Promise.resolve();
  contentRuntimeSuspended = false;
  return options.reconcile === false ? Promise.resolve() : handlePageLoad(url, frame);
}

/**
 * Terminal cleanup for a WXT content-script realm that is being replaced.
 *
 * Scopes are invalidated without invoking module-level onDisable hooks, whose
 * broad DOM lookups could otherwise remove UI already created by the next
 * realm. The invalidated realm cannot reconcile or launch features again.
 */
export function disposeActiveContentFeaturesForInvalidation(): Promise<void> {
  if (contentInvalidationCleanup) return contentInvalidationCleanup;
  contentRuntimeInvalidated = true;
  invalidateContentPolicy();
  cancelContentRequests();
  featureLaunchGeneration += 1;
  latestFeatureLaunchIntent = Object.freeze({
    featureId: '',
    generation: featureLaunchGeneration,
    pending: false,
  });

  const owners = new Set([...activeContentFeatures.values(), ...retiredContentFeatures,
    ...Array.from(pendingContentScopes.values(), (pending) => pending.owner)]);
  const pendingScopes = Array.from(pendingContentScopes.keys());
  activeContentFeatures.clear();
  pendingContentScopes.clear();
  retiredContentFeatures.clear();
  const scopesToDispose = new Set<LifecycleScope>(pendingScopes);
  for (const state of owners) {
    notifyFeatureDeactivated(state.featureId);
    reportContentRetirement(state.featureId);
    if (state.pageScope) scopesToDispose.add(state.pageScope);
    scopesToDispose.add(state.enableScope);
  }
  contentInvalidationCleanup = Promise.all(
    Array.from(scopesToDispose, (scope) => scope.dispose()),
  ).then(() => undefined);
  return contentInvalidationCleanup;
}

export function handlePageLoad(url: string, frame = topFrameContext): Promise<void> {
  if (contentRuntimeInvalidated || contentRuntimeSuspended) return Promise.resolve();
  invalidateContentPolicy();
  const afterBoundaryChange = updateContentTarget(url, frame);
  for (const featureId of activeContentFeatures.keys()) {
    notifyFeatureDeactivated(featureId);
  }
  const request = captureContentRequest(url, frame);
  return enqueueContentOperation(async () => {
    if (afterBoundaryChange) {
      // Loads and physical shell mutations can notify multiple owners. Revoke
      // old scopes immediately, then reconcile after the boundary settles.
      await new Promise<void>(resolve => {
        const cancel = deferAfterNativeControlEvent(request.target.hostDocument, finish);
        function finish() { cancel(); request.controller.signal.removeEventListener('abort', finish); resolve(); }
        request.controller.signal.addEventListener('abort', finish, { once: true });
        if (request.controller.signal.aborted) finish();
      });
    }
    await reconcileContentRequest(request);
  });
}

export function handleFeatureTogglesChanged(
  url: string,
  frame = topFrameContext,
  changedFeatureIds?: readonly string[],
): Promise<void> {
  if (contentRuntimeInvalidated) return Promise.resolve();
  invalidateContentPolicy();
  if (contentRuntimeSuspended) return Promise.resolve();
  updateContentTarget(url, frame);
  retireAffectedContentFeatures(resolveAffectedContentFeatureIds(changedFeatureIds));
  const request = captureContentRequest(url, frame);
  return enqueueContentOperation(() => reconcileContentRequest(request, changedFeatureIds));
}

export interface FeatureLaunchOptions {
  activateIfDisabled?: boolean;
  confirmActivation?: FeatureActivationConsentPrompt;
  expiresAt?: number;
  panelInput?: FeatureContext['panelInput'];
}

async function launchFeatureNow(
  featureId: string,
  url: string,
  frame: FrameContext,
  options: FeatureLaunchOptions,
  launchGeneration: number,
  contentRequest: ContentRequest,
): Promise<{ error?: string; ok: boolean }> {
  let executionStarted = false;
  let executionOwner: ActiveContentFeature | undefined;
  let executionAuthorizationCurrent: (() => boolean) | undefined;
  let genuineEnableFailure = false;
  try {
    await drainRetiredContentFeatures();
    if (contentRuntimeInvalidated || contentRuntimeSuspended) {
      throw new Error('The content runtime was invalidated before launch.');
    }
    const assertNotExpired = (): void => {
      if (options.expiresAt !== undefined && Date.now() >= options.expiresAt) {
        throw new Error('The feature launch request expired before execution.');
      }
    };
    assertNotExpired();
    const initialRevision = contentPolicyRevision;
    const assertInitialRequestAuthorized = (): void => {
      assertNotExpired();
      if (
        !revalidateContentRequestTarget(contentRequest) || initialRevision !== contentPolicyRevision ||
        location.href !== url
      ) {
        throw new Error(
          'The NetSuite page or feature authorization changed before activation.',
        );
      }
    };
    assertInitialRequestAuthorized();

    const launchRequest = {
      activateIfDisabled: options.activateIfDisabled,
      assertAuthorized: assertInitialRequestAuthorized,
      confirmActivation: options.confirmActivation,
      featureId,
      frame,
      panelInput: options.panelInput,
      root: document,
      url,
    };
    await resolveFeatureLaunch(launchRequest);

    let resolution: Awaited<ReturnType<typeof resolveFeatureLaunch>> | undefined;
    let authorizedRevision = contentPolicyRevision;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      authorizedRevision = contentPolicyRevision;
      if (location.href !== url) {
        throw new Error(
          'The NetSuite page changed before the feature could launch.',
        );
      }
      const assertStableRequestAuthorized = (): void => {
        assertNotExpired();
        if (
          !revalidateContentRequestTarget(contentRequest) || authorizedRevision !== contentPolicyRevision ||
          location.href !== url
        ) {
          throw new Error(
            'The NetSuite page or feature authorization changed during validation.',
          );
        }
      };
      try {
        resolution = await resolveFeatureLaunch({
          ...launchRequest,
          activateIfDisabled: false,
          assertAuthorized: assertStableRequestAuthorized,
          confirmActivation: undefined,
        });
      } catch (error) {
        if (
          authorizedRevision !== contentPolicyRevision &&
          location.href === url &&
          attempt < 2
        ) {
          resolution = undefined;
          continue;
        }
        throw error;
      }
      if (
        authorizedRevision === contentPolicyRevision &&
        location.href === url
      ) {
        break;
      }
      resolution = undefined;
    }
    if (!resolution) {
      throw new Error(
        'The NetSuite page or feature authorization changed before launch.',
      );
    }
    const { entry, feature } = resolution;
    if (!entry.renderPanel && !entry.onAction) {
      throw new Error(`Feature has no launchable panel or action: ${feature.id}`);
    }
    const uiCompatibility = evaluateNetSuiteUiCompatibility(
      feature,
      resolveNetSuiteUiAdapter(document),
    );
    if (!uiCompatibility.allowed) {
      throw new Error(uiCompatibility.reason ?? 'The feature is unavailable in this NetSuite UI.');
    }

    executionAuthorizationCurrent = () =>
      (options.expiresAt === undefined || Date.now() < options.expiresAt)
      && revalidateContentRequestTarget(contentRequest)
      && authorizedRevision === contentPolicyRevision && location.href === url;
    const assertStillAuthorized = (): void => {
      assertNotExpired();
      if (!executionAuthorizationCurrent!() || executionOwner?.enableScope.signal.aborted) {
        throw new Error(
          'The NetSuite page or feature authorization changed before execution.',
        );
      }
    };
    assertStillAuthorized();
    // A first manual launch establishes the target only after stable policy and
    // UI validation. Later navigation must see this baseline before queueing.
    latestContentTarget ??= contentRequest.target;

    executionStarted = true;
    reportFeatureState(feature.id, true, 'starting');
    let state = activeContentFeatures.get(feature.id);
    if (!state) {
      const enableScope = new LifecycleScope();
      const enableContext: FeatureContext = {
        ...resolution.context,
        scope: enableScope,
        uiAdapter: resolveNetSuiteUiAdapter(document),
        pageContext: resolveNetSuitePageContext(document, { hostUrl: url }),
        reportState: scopedStateReporter(feature.id, enableScope),
      };
      const owner: ActiveContentFeature = { featureId: feature.id, enableScope, entry, enableContext };
      executionOwner = owner;
      pendingContentScopes.set(enableScope, { owner, phase: 'manual' });
      try {
        await waitForContentRequest(contentRequest, entry.onEnable?.(enableContext), enableScope);
        assertStillAuthorized();
        state = owner;
        activeContentFeatures.set(feature.id, state);
      } catch (error) {
        // Classify before our own teardown aborts this owner. The outer catch
        // still revalidates after cleanup, so a later revocation wins.
        genuineEnableFailure = !enableScope.signal.aborted && executionAuthorizationCurrent();
        await disableContentFeature(feature, owner, url, frame, {});
        throw error;
      }
    } else {
      executionOwner = state;
      pendingContentScopes.set(state.enableScope, { owner: state, phase: 'manual' });
    }
    executionOwner = state;
    assertStillAuthorized();

    const context: FeatureContext = {
      ...resolution.context,
      scope: state.enableScope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      pageContext: resolveNetSuitePageContext(document, { hostUrl: url }),
      reportState: scopedStateReporter(feature.id, state.enableScope),
    };
    reportFeatureState(feature.id, true, 'running');
    if (entry.renderPanel) {
      if (launchGeneration !== latestFeatureLaunchIntent.generation) {
        throw new Error('A newer feature launch superseded this panel.');
      }
      const { presentWorkbench } = await import('./ui-kit/workbench');
      assertStillAuthorized();
      if (launchGeneration !== latestFeatureLaunchIntent.generation) {
        throw new Error('A newer feature launch superseded this panel.');
      }
      presentWorkbench({
        context,
        initialFeatureId: feature.id,
        launchGeneration,
      });
    } else {
      assertStillAuthorized();
      await entry.onAction?.(context);
      assertStillAuthorized();
      reportFeatureState(feature.id, true, 'ready', 'awaiting-action');
    }
    return { ok: true };
  } catch (error) {
    if (executionStarted && executionAuthorizationCurrent?.()
      && (genuineEnableFailure || !executionOwner?.enableScope.signal.aborted)) {
      reportFeatureState(featureId, true, 'error', 'action-failed');
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : `Feature action failed: ${featureId}`,
    };
  } finally {
    // Keep the immutable owner pending through enable, import, action and error
    // cleanup; never remove a registration that now belongs to another owner.
    if (executionOwner && pendingContentScopes.get(executionOwner.enableScope)?.owner === executionOwner) {
      pendingContentScopes.delete(executionOwner.enableScope);
    }
  }
}

export function launchFeature(
  featureId: string,
  url: string,
  frame: FrameContext = topFrameContext,
  options: FeatureLaunchOptions = {},
): Promise<{ error?: string; ok: boolean }> {
  if (contentRuntimeInvalidated || contentRuntimeSuspended) {
    return Promise.resolve({
      ok: false,
      error: contentRuntimeInvalidated ? 'The content runtime was invalidated before launch.' : 'The content runtime is suspended on this page.',
    });
  }
  const launchGeneration = ++featureLaunchGeneration;
  latestFeatureLaunchIntent = Object.freeze({
    featureId,
    generation: launchGeneration,
    pending: true,
  });
  const contentRequest = captureContentRequest(url, frame);
  const operation = enqueueContentOperation(
    () => launchFeatureNow(featureId, url, frame, options, launchGeneration, contentRequest),
  );
  return operation.finally(() => {
    contentRequests.delete(contentRequest.controller);
    if (latestFeatureLaunchIntent.generation === launchGeneration) {
      latestFeatureLaunchIntent = Object.freeze({
        featureId,
        generation: launchGeneration,
        pending: false,
      });
    }
  });
}

/** @deprecated Use launchFeature so every caller shares the same policy boundary. */
export const handleFeatureAction = launchFeature;
