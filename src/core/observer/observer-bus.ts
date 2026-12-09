export type ObserverCallback = (mutations: MutationRecord[]) => void;

export interface DomMutationSubscriptionOptions {
  /** Defaults to true. False limits delivery to mutations of the subscribed root. */
  readonly subtree?: boolean;
  readonly attributes?: boolean;
  readonly attributeFilter?: readonly string[];
  readonly characterData?: boolean;
}

interface NormalizedSubscriptionOptions {
  subtree: boolean;
  attributes: boolean;
  attributeFilter?: readonly string[];
  characterData: boolean;
}

interface ObserverSubscriber {
  callback: ObserverCallback;
  options: NormalizedSubscriptionOptions;
}

interface RootObserverState {
  observer: MutationObserver;
  observedOptionsKey?: string;
  subscribers: Map<string, ObserverSubscriber>;
}

interface SubscriptionState {
  root: Node;
  token: symbol;
}

const roots = new Map<Node, RootObserverState>();
const subscriptions = new Map<string, SubscriptionState>();
let deliveryBatches = 0;
let callbackFailures = 0;

const DEFAULT_SUBSCRIPTION_OPTIONS: NormalizedSubscriptionOptions = Object.freeze({
  subtree: true,
  attributes: false,
  characterData: false,
});

function normalizeSubscriptionOptions(
  options: DomMutationSubscriptionOptions | undefined,
): NormalizedSubscriptionOptions {
  if (!options) return DEFAULT_SUBSCRIPTION_OPTIONS;
  const attributeFilter = options.attributeFilter === undefined
    ? undefined
    : Object.freeze([...new Set(options.attributeFilter)].sort());
  return Object.freeze({
    subtree: options.subtree !== false,
    attributes: options.attributes === true || attributeFilter !== undefined,
    attributeFilter,
    characterData: options.characterData === true,
  });
}

function buildObserverOptions(
  subscribers: Iterable<ObserverSubscriber>,
): MutationObserverInit {
  const subscriptionOptions = [...subscribers].map((subscriber) => subscriber.options);
  const attributeSubscribers = subscriptionOptions.filter((options) => options.attributes);
  const observerOptions: MutationObserverInit = {
    childList: true, subtree: subscriptionOptions.some((options) => options.subtree),
  };

  if (attributeSubscribers.length > 0) {
    observerOptions.attributes = true;
    const observesEveryAttribute = attributeSubscribers.some(
      (options) => options.attributeFilter === undefined,
    );
    if (!observesEveryAttribute) {
      observerOptions.attributeFilter = [...new Set(
        attributeSubscribers.flatMap((options) => options.attributeFilter ?? []),
      )].sort();
    }
  }
  if (subscriptionOptions.some((options) => options.characterData)) {
    observerOptions.characterData = true;
  }
  return observerOptions;
}

function observerOptionsKey(options: MutationObserverInit): string {
  return JSON.stringify({
    subtree: options.subtree === true,
    attributes: options.attributes === true,
    attributeFilter: options.attributeFilter ?? null,
    characterData: options.characterData === true,
  });
}

function refreshObserver(root: Node, state: RootObserverState): void {
  if (state.subscribers.size === 0) return;
  const options = buildObserverOptions(state.subscribers.values());
  const nextOptionsKey = observerOptionsKey(options);
  if (state.observedOptionsKey === nextOptionsKey) return;

  // Re-observing the same target replaces its options without discarding queued
  // mutation records. In particular, do not disconnect when the union narrows.
  state.observer.observe(root, options);
  state.observedOptionsKey = nextOptionsKey;
}

function shouldDeliverMutation(
  mutation: MutationRecord,
  options: NormalizedSubscriptionOptions,
  root: Node,
): boolean {
  if (!options.subtree && mutation.target !== root) return false;
  if (mutation.type === 'childList') return true;
  if (mutation.type === 'characterData') return options.characterData;
  if (mutation.type !== 'attributes' || !options.attributes) return false;
  if (options.attributeFilter === undefined) return true;
  return mutation.attributeName !== null
    && options.attributeFilter.includes(mutation.attributeName);
}

function getOwnerDocument(root: Node): Document | undefined {
  return root.nodeType === Node.DOCUMENT_NODE
    ? root as Document
    : root.ownerDocument ?? undefined;
}

function isIgnoredEditorMutation(mutation: MutationRecord): boolean {
  const target = mutation?.target;
  if (!target) return false;
  const element = target instanceof Element ? target : (target.parentElement ?? null);
  if (!element) return false;
  return Boolean(
    element.closest(
      '.cm-editor, .cm-scroller, .cm-content, .CodeMirror, [data-widget="Code"]',
    ),
  );
}

function ensureObserver(root: Node): RootObserverState {
  const existing = roots.get(root);
  if (existing) return existing;

  const subscribers = new Map<string, ObserverSubscriber>();
  const ownerWindow = getOwnerDocument(root)?.defaultView;
  const Observer = ownerWindow?.MutationObserver ?? MutationObserver;
  const observer = new Observer((mutations) => {
    const relevant = mutations.filter((m) => !isIgnoredEditorMutation(m));
    if (relevant.length === 0) return;
    let delivered = false;
    // Snapshot delivery: a subscriber may dispose/re-register during its callback.
    for (const [id, subscriber] of [...subscribers.entries()]) {
      if (subscribers.get(id) !== subscriber) continue;
      const subscriberMutations = relevant.filter((mutation) =>
        shouldDeliverMutation(mutation, subscriber.options, root));
      if (subscriberMutations.length === 0) continue;
      if (!delivered) {
        deliveryBatches += 1;
        delivered = true;
      }
      try {
        // Async callbacks are permitted by TypeScript's void callback convention.
        // Neither a throw nor a rejection may starve unrelated subscribers.
        void Promise.resolve(subscriber.callback(subscriberMutations)).catch(() => {
          callbackFailures += 1;
        });
      } catch {
        callbackFailures += 1;
      }
    }
  });
  const state = { observer, subscribers };
  roots.set(root, state);
  return state;
}

function removeSubscription(subscriberId: string, subscription: SubscriptionState): void {
  if (subscriptions.get(subscriberId)?.token !== subscription.token) return;
  subscriptions.delete(subscriberId);
  const state = roots.get(subscription.root);
  if (!state) return;
  state.subscribers.delete(subscriberId);
  if (state.subscribers.size === 0) {
    state.observer.disconnect();
    roots.delete(subscription.root);
  } else {
    refreshObserver(subscription.root, state);
  }
}

export function subscribeDomMutations(
  subscriberId: string,
  callback: ObserverCallback,
  root: Node = document.documentElement,
  options?: DomMutationSubscriptionOptions,
): () => void {
  const previous = subscriptions.get(subscriberId);
  const replacingOnSameRoot = previous?.root === root;
  if (previous && !replacingOnSameRoot) removeSubscription(subscriberId, previous);

  const state = ensureObserver(root);
  const subscription = { root, token: Symbol(subscriberId) };
  const subscriber = {
    callback,
    options: normalizeSubscriptionOptions(options),
  };
  state.subscribers.set(subscriberId, subscriber);
  subscriptions.set(subscriberId, subscription);
  refreshObserver(root, state);

  return () => {
    removeSubscription(subscriberId, subscription);
  };
}

export function resetObserverBus(): void {
  subscriptions.clear();
  for (const state of roots.values()) {
    state.subscribers.clear();
    state.observer.disconnect();
  }
  roots.clear();
  deliveryBatches = 0;
  callbackFailures = 0;
}

/** Counts only: no DOM references, subscriber names, mutations or error text. */
export function getObserverBusDiagnostics() {
  return { activeRoots: roots.size, activeSubscriptions: subscriptions.size, deliveryBatches, callbackFailures };
}
