// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getObserverBusDiagnostics,
  resetObserverBus,
  subscribeDomMutations,
} from '../src/core/observer/observer-bus';

/**
 * Narrow standards-faithful observer double: observe() replaces options for an
 * existing target without dropping queued records; disconnect() drops them.
 * happy-dom 20.9.0 updates only one of its internal option references on a
 * repeated observe(), so it cannot establish that widening contract reliably.
 * Native DOM delivery remains covered by the real-browser tagger fixture.
 */
class ContractMutationObserver implements MutationObserver {
  static instances: ContractMutationObserver[] = [];
  readonly observeCalls: Array<{ target: Node; options: MutationObserverInit }> = [];
  disconnectCalls = 0;
  #target?: Node;
  #options: MutationObserverInit = {};
  #records: MutationRecord[] = [];

  constructor(private readonly callback: MutationCallback) {
    ContractMutationObserver.instances.push(this);
  }

  observe(target: Node, options: MutationObserverInit): void {
    this.#target = target;
    this.#options = {
      ...options,
      ...(options.attributeFilter ? { attributeFilter: [...options.attributeFilter] } : {}),
    };
    this.observeCalls.push({ target, options: this.#options });
  }

  disconnect(): void {
    this.disconnectCalls += 1;
    this.#target = undefined;
    this.#records = [];
  }

  takeRecords(): MutationRecord[] {
    return this.#records.splice(0);
  }

  enqueue(record: MutationRecord): void {
    if (!this.#target || (record.target !== this.#target && (!this.#options.subtree || !this.#target.contains(record.target)))) return;
    const accepted = record.type === 'childList' ? this.#options.childList
      : record.type === 'characterData' ? this.#options.characterData
        : this.#options.attributes && (this.#options.attributeFilter === undefined
          || (record.attributeName !== null && this.#options.attributeFilter.includes(record.attributeName)));
    if (accepted) this.#records.push(record);
  }

  flush(): void {
    const records = this.takeRecords();
    if (records.length > 0) this.callback(records, this);
  }
}

function record(type: MutationRecordType, target: Node, attributeName: string | null = null): MutationRecord {
  return {
    type, target, attributeName, attributeNamespace: null,
    oldValue: null, nextSibling: null, previousSibling: null,
    addedNodes: [], removedNodes: [],
  } as unknown as MutationRecord;
}

function currentObserver(): ContractMutationObserver {
  expect(ContractMutationObserver.instances).toHaveLength(1);
  return ContractMutationObserver.instances[0];
}

describe('observer bus opt-in observation contract', () => {
  beforeEach(() => {
    resetObserverBus();
    document.body.innerHTML = '<div id="native-target">Native value</div>';
    ContractMutationObserver.instances = [];
    vi.stubGlobal('MutationObserver', ContractMutationObserver);
  });

  afterEach(() => {
    resetObserverBus();
    vi.unstubAllGlobals();
  });

  it('keeps default subscriptions child-list-only while opt-in subscribers receive their own mutation types', () => {
    const defaultCallback = vi.fn();
    const attributeCallback = vi.fn();
    const characterCallback = vi.fn();
    const root = document.documentElement;
    subscribeDomMutations('default', defaultCallback, root);
    const observer = currentObserver();
    expect(observer.observeCalls[0].options).toEqual({ childList: true, subtree: true });

    subscribeDomMutations('attributes', attributeCallback, root, { attributeFilter: ['class'] });
    subscribeDomMutations('characters', characterCallback, root, { characterData: true });
    expect(currentObserver()).toBe(observer);
    expect(observer.observeCalls.at(-1)?.options).toEqual({
      attributes: true, attributeFilter: ['class'], characterData: true, childList: true, subtree: true,
    });

    const target = document.getElementById('native-target')!;
    const children = record('childList', target);
    const attribute = record('attributes', target, 'class');
    const text = record('characterData', target.firstChild!);
    observer.enqueue(children);
    observer.enqueue(attribute);
    observer.enqueue(text);
    observer.flush();

    expect(defaultCallback).toHaveBeenCalledExactlyOnceWith([children]);
    expect(attributeCallback).toHaveBeenCalledExactlyOnceWith([children, attribute]);
    expect(characterCallback).toHaveBeenCalledExactlyOnceWith([children, text]);
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 1, activeSubscriptions: 3, deliveryBatches: 1 });
  });

  it('observes only direct root mutations for an explicitly shallow subscription', () => {
    const root = document.body;
    const callback = vi.fn();
    const stop = subscribeDomMutations('shallow', callback, root, { subtree: false });
    const observer = currentObserver();
    expect(observer.observeCalls.at(-1)?.options).toEqual({ childList: true, subtree: false });
    const direct = record('childList', root);
    observer.enqueue(record('childList', root.firstChild!));
    observer.enqueue(direct);
    observer.flush();
    expect(callback).toHaveBeenCalledExactlyOnceWith([direct]);
    stop();
    expect(observer.disconnectCalls).toBe(1);
  });

  it('isolates shallow delivery while a deep subscriber shares and then leaves the root', () => {
    const root = document.body;
    const shallow = vi.fn();
    const deep = vi.fn();
    const stopShallow = subscribeDomMutations('shallow', shallow, root, { subtree: false, attributes: true });
    const stopDeep = subscribeDomMutations('deep', deep, root, { attributes: true, characterData: true });
    const observer = currentObserver();
    expect(observer.observeCalls.at(-1)?.options.subtree).toBe(true);
    const direct = record('childList', root);
    const nested = record('childList', root.firstChild!);
    const rootAttribute = record('attributes', root, 'class');
    const nestedAttribute = record('attributes', root.firstChild!, 'class');
    const nestedText = record('characterData', root.firstChild!.firstChild!);
    for (const mutation of [direct, nested, rootAttribute, nestedAttribute, nestedText]) observer.enqueue(mutation);
    observer.flush();
    expect(shallow).toHaveBeenCalledExactlyOnceWith([direct, rootAttribute]);
    expect(deep).toHaveBeenCalledExactlyOnceWith([direct, nested, rootAttribute, nestedAttribute, nestedText]);
    // Preserve pending root records while narrowing; deep queued noise stays excluded.
    observer.enqueue(direct); observer.enqueue(nested);
    stopDeep();
    expect(observer.disconnectCalls).toBe(0);
    expect(observer.observeCalls.at(-1)?.options.subtree).toBe(false);
    observer.flush();
    expect(shallow).toHaveBeenLastCalledWith([direct]);
    expect(deep).toHaveBeenCalledTimes(1);
    stopShallow();
    expect(observer.disconnectCalls).toBe(1);
  });

  it('reconfigures a same-id deep subscription as shallow without obsolete cleanup removing it', () => {
    const root = document.body;
    const previous = vi.fn();
    const replacement = vi.fn();
    const stopPrevious = subscribeDomMutations('same-depth', previous, root);
    const observer = currentObserver();
    observer.enqueue(record('childList', root.firstChild!));
    const direct = record('childList', root); observer.enqueue(direct);
    const stopReplacement = subscribeDomMutations('same-depth', replacement, root, { subtree: false });
    stopPrevious(); observer.flush();
    expect(observer.observeCalls.at(-1)?.options.subtree).toBe(false);
    expect(previous).not.toHaveBeenCalled();
    expect(replacement).toHaveBeenCalledExactlyOnceWith([direct]);
    stopReplacement();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('unions sorted attribute filters and narrows delivery to each subscriber’s declared filter', () => {
    const root = document.documentElement;
    const first = vi.fn();
    const second = vi.fn();
    const callerFilter = ['id', 'class', 'id'];
    subscribeDomMutations('first', first, root, { attributeFilter: callerFilter });
    subscribeDomMutations('second', second, root, { attributes: true, attributeFilter: ['title', 'id'] });
    callerFilter.push('hidden');
    const observer = currentObserver();
    expect(observer.observeCalls.at(-1)?.options).toEqual({
      attributes: true, attributeFilter: ['class', 'id', 'title'], childList: true, subtree: true,
    });

    const target = document.getElementById('native-target')!;
    const classChange = record('attributes', target, 'class');
    const idChange = record('attributes', target, 'id');
    const titleChange = record('attributes', target, 'title');
    observer.enqueue(classChange);
    observer.enqueue(idChange);
    observer.enqueue(titleChange);
    observer.enqueue(record('attributes', target, 'hidden'));
    observer.flush();

    expect(first).toHaveBeenCalledExactlyOnceWith([classChange, idChange]);
    expect(second).toHaveBeenCalledExactlyOnceWith([idChange, titleChange]);
  });

  it('supports an unfiltered attribute subscriber and restores the remaining filter without disconnecting', () => {
    const root = document.documentElement;
    const filtered = vi.fn();
    const allAttributes = vi.fn();
    subscribeDomMutations('filtered', filtered, root, { attributeFilter: ['id'] });
    const stopAll = subscribeDomMutations('all-attributes', allAttributes, root, { attributes: true });
    const observer = currentObserver();
    expect(observer.observeCalls.at(-1)?.options).toEqual({ attributes: true, childList: true, subtree: true });

    const target = document.getElementById('native-target')!;
    const styleChange = record('attributes', target, 'style');
    observer.enqueue(styleChange);
    observer.flush();
    expect(filtered).not.toHaveBeenCalled();
    expect(allAttributes).toHaveBeenCalledExactlyOnceWith([styleChange]);

    stopAll();
    expect(observer.disconnectCalls).toBe(0);
    expect(observer.observeCalls.at(-1)?.options).toEqual({
      attributes: true, attributeFilter: ['id'], childList: true, subtree: true,
    });
    observer.enqueue(record('attributes', target, 'style'));
    const idChange = record('attributes', target, 'id');
    observer.enqueue(idChange);
    observer.flush();
    expect(filtered).toHaveBeenCalledExactlyOnceWith([idChange]);
    expect(allAttributes).toHaveBeenCalledTimes(1);
  });

  it('preserves queued child-list records while widening and narrowing a live observer', () => {
    const root = document.documentElement;
    const defaultCallback = vi.fn();
    const expandedCallback = vi.fn();
    const stopDefault = subscribeDomMutations('default', defaultCallback, root);
    const observer = currentObserver();
    const target = document.getElementById('native-target')!;
    const beforeWidening = record('childList', target);
    observer.enqueue(beforeWidening);
    const stopExpanded = subscribeDomMutations('expanded', expandedCallback, root, { attributes: true, characterData: true });
    const queuedAttribute = record('attributes', target, 'class');
    observer.enqueue(queuedAttribute);
    const beforeNarrowing = record('childList', target);
    observer.enqueue(beforeNarrowing);

    stopExpanded();
    expect(observer.disconnectCalls).toBe(0);
    expect(observer.observeCalls.at(-1)?.options).toEqual({ childList: true, subtree: true });
    observer.flush();

    expect(defaultCallback).toHaveBeenCalledExactlyOnceWith([beforeWidening, beforeNarrowing]);
    expect(expandedCallback).not.toHaveBeenCalled();
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 1, activeSubscriptions: 1, deliveryBatches: 1 });
    stopDefault();
    expect(observer.disconnectCalls).toBe(1);
    expect(getObserverBusDiagnostics()).toMatchObject({ activeRoots: 0, activeSubscriptions: 0 });
  });

  it('replaces a same-root subscriber atomically and makes its obsolete unsubscribe token harmless', () => {
    const root = document.documentElement;
    const oldCallback = vi.fn();
    const replacementCallback = vi.fn();
    const stopOld = subscribeDomMutations('same-id', oldCallback, root, { attributeFilter: ['id'] });
    const observer = currentObserver();
    const target = document.getElementById('native-target')!;
    const queuedChildList = record('childList', target);
    observer.enqueue(queuedChildList);

    const stopReplacement = subscribeDomMutations('same-id', replacementCallback, root, { characterData: true });
    stopOld();
    expect(currentObserver()).toBe(observer);
    expect(observer.disconnectCalls).toBe(0);
    expect(observer.observeCalls.at(-1)?.options).toEqual({ characterData: true, childList: true, subtree: true });
    const textChange = record('characterData', target.firstChild!);
    observer.enqueue(textChange);
    observer.flush();

    expect(oldCallback).not.toHaveBeenCalled();
    expect(replacementCallback).toHaveBeenCalledExactlyOnceWith([queuedChildList, textChange]);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
    stopReplacement();
    stopOld();
    stopReplacement();
    expect(observer.disconnectCalls).toBe(1);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('does not reconfigure identical unions or drop queued work when a redundant subscriber leaves', () => {
    const root = document.documentElement;
    const first = vi.fn();
    const second = vi.fn();
    subscribeDomMutations('first', first, root, { attributeFilter: ['id', 'class'] });
    const observer = currentObserver();
    const stopSecond = subscribeDomMutations('second', second, root, { attributeFilter: ['class', 'id', 'id'] });
    expect(observer.observeCalls).toHaveLength(1);
    const attribute = record('attributes', document.getElementById('native-target')!, 'id');
    observer.enqueue(attribute);

    stopSecond();
    expect(observer.observeCalls).toHaveLength(1);
    expect(observer.disconnectCalls).toBe(0);
    observer.flush();

    expect(first).toHaveBeenCalledExactlyOnceWith([attribute]);
    expect(second).not.toHaveBeenCalled();
  });

  it('removes the final subscriber without delivering its queued work and allows a fresh observer', () => {
    const callback = vi.fn();
    const stop = subscribeDomMutations('only', callback, document.documentElement, { characterData: true });
    const observer = currentObserver();
    observer.enqueue(record('characterData', document.getElementById('native-target')!.firstChild!));

    stop();
    observer.flush();
    expect(callback).not.toHaveBeenCalled();
    expect(observer.disconnectCalls).toBe(1);
    subscribeDomMutations('new', vi.fn(), document.documentElement);
    expect(ContractMutationObserver.instances).toHaveLength(2);
    expect(ContractMutationObserver.instances[1].observeCalls[0].options).toEqual({ childList: true, subtree: true });
  });
});
