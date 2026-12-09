import {
  netSuiteAnchorRegistry,
  type NetSuiteAnchorId,
  type NetSuiteAnchorResolution,
  type NetSuiteAnchorRegistry,
} from './anchor-registry';
import type { NetSuitePageContext } from './page-context';

export type NetSuitePlacementPosition = 'after' | 'append' | 'before' | 'prepend';
export type NetSuitePlacementLeaseStatus = 'idle' | 'pending' | 'ambiguous' | 'placed' | 'unsupported' | 'disposed';
export type NetSuitePlacementAvailability = 'available' | 'pending' | 'ambiguous' | 'unsupported';

export interface NetSuitePlacementLeaseSnapshot {
  readonly anchor: NetSuiteAnchorResolution;
  readonly ownerId: string;
  readonly status: NetSuitePlacementLeaseStatus;
  readonly element?: HTMLElement;
}

export interface NetSuitePlacementLeaseOptions {
  readonly anchorId: NetSuiteAnchorId;
  readonly variantId?: string;
  readonly context: NetSuitePageContext | (() => NetSuitePageContext);
  readonly createElement: (document: Document) => HTMLElement;
  readonly ownerId: string;
  readonly placement?: NetSuitePlacementPosition;
  readonly priority?: number;
  readonly registry?: NetSuiteAnchorRegistry;
  readonly signal?: AbortSignal;
  /** Manual owners must reconcile after their own document/load discovery. */
  readonly observation?: 'automatic' | 'manual';
  readonly onChange?: (snapshot: NetSuitePlacementLeaseSnapshot) => void;
  readonly onAvailability?: (
    availability: NetSuitePlacementAvailability,
    snapshot: NetSuitePlacementLeaseSnapshot,
  ) => void;
}

interface SlotMember {
  readonly element: HTMLElement;
  readonly ownerId: string;
  readonly priority: number;
}

interface PlacementSlot {
  readonly anchor: Element;
  readonly element: HTMLElement;
  readonly members: Map<NetSuitePlacementLease, SlotMember>;
  readonly placement: NetSuitePlacementPosition;
}

const anchorSlots = new WeakMap<Element, Map<NetSuitePlacementPosition, PlacementSlot>>();

function placeSlot(anchor: Element, slot: HTMLElement, placement: NetSuitePlacementPosition): boolean {
  if (placement === 'prepend') {
    anchor.insertBefore(slot, anchor.firstChild);
    return true;
  }
  if (placement === 'append') {
    anchor.append(slot);
    return true;
  }
  const parent = anchor.parentNode;
  if (!parent) return false;
  if (placement === 'before') parent.insertBefore(slot, anchor);
  else parent.insertBefore(slot, anchor.nextSibling);
  return true;
}

function getOrCreateSlot(anchor: Element, placement: NetSuitePlacementPosition): PlacementSlot | undefined {
  let slots = anchorSlots.get(anchor);
  if (!slots) {
    slots = new Map();
    anchorSlots.set(anchor, slots);
  }
  const existing = slots.get(placement);
  if (existing?.element.isConnected) return existing;

  const slotElement = anchor.ownerDocument.createElement('span');
  slotElement.dataset.nspPlacementSlot = placement;
  slotElement.setAttribute('role', 'presentation');
  slotElement.style.display = 'contents';
  if (!placeSlot(anchor, slotElement, placement)) return undefined;
  const slot: PlacementSlot = { anchor, element: slotElement, members: new Map(), placement };
  slots.set(placement, slot);
  return slot;
}

function sortSlot(slot: PlacementSlot): void {
  const members = Array.from(slot.members.values()).sort((left, right) => (
    left.priority - right.priority || left.ownerId.localeCompare(right.ownerId)
  ));
  const current = Array.from(slot.element.children);
  if (current.length === members.length && members.every((member, index) => current[index] === member.element)) return;
  for (const member of members) slot.element.append(member.element);
}

function removeEmptySlot(slot: PlacementSlot): void {
  if (slot.members.size > 0) return;
  slot.element.remove();
  const slots = anchorSlots.get(slot.anchor);
  if (!slots) return;
  if (slots.get(slot.placement) !== slot) return;
  slots.delete(slot.placement);
  if (slots.size === 0) anchorSlots.delete(slot.anchor);
}

function readContext(source: NetSuitePlacementLeaseOptions['context']): NetSuitePageContext {
  return typeof source === 'function' ? source() : source;
}

export class NetSuitePlacementLease {
  readonly #options: NetSuitePlacementLeaseOptions;
  readonly #registry: NetSuiteAnchorRegistry;
  readonly #placement: NetSuitePlacementPosition;
  #status: NetSuitePlacementLeaseStatus = 'idle';
  #resolution: NetSuiteAnchorResolution;
  #slot?: PlacementSlot;
  #element?: HTMLElement;
  #observers: MutationObserver[] = [];
  #observedDocuments = new Set<Document>();
  #scheduled = false;
  #started = false;
  #lastAvailability?: NetSuitePlacementAvailability;

  constructor(options: NetSuitePlacementLeaseOptions) {
    if (!options.ownerId.trim()) throw new Error('A placement lease requires a non-empty ownerId.');
    this.#options = options;
    this.#registry = options.registry ?? netSuiteAnchorRegistry;
    this.#placement = options.placement ?? 'append';
    this.#resolution = this.#registry.resolve(options.anchorId, readContext(options.context), options.variantId);
  }

  get element(): HTMLElement | undefined {
    return this.#element;
  }

  get status(): NetSuitePlacementLeaseStatus {
    return this.#status;
  }

  snapshot(): NetSuitePlacementLeaseSnapshot {
    return {
      anchor: this.#resolution,
      ownerId: this.#options.ownerId,
      status: this.#status,
      element: this.#element,
    };
  }

  start(): this {
    if (this.#status === 'disposed') throw new Error('A disposed placement lease cannot be restarted.');
    if (this.#started) return this;
    this.#started = true;
    if (this.#options.signal?.aborted) {
      this.dispose();
      return this;
    }
    this.#options.signal?.addEventListener('abort', this.#handleAbort, { once: true });
    this.#observeCurrentDocuments();
    if (this.#options.observation !== 'manual') {
      readContext(this.#options.context).hostDocument.addEventListener('load', this.#handleDocumentChange, true);
    }
    this.reconcile();
    return this;
  }

  reconcile(): NetSuitePlacementLeaseSnapshot {
    if (this.#status === 'disposed') return this.snapshot();
    const context = readContext(this.#options.context);
    this.#observeCurrentDocuments();
    this.#resolution = this.#registry.resolve(this.#options.anchorId, context, this.#options.variantId);

    if (this.#resolution.status !== 'available' || !this.#resolution.element || !this.#resolution.document) {
      this.#detachFromSlot();
      this.#setStatus(this.#resolution.status === 'unsupported' ? 'unsupported'
        : this.#resolution.status === 'ambiguous' ? 'ambiguous' : 'pending');
      return this.snapshot();
    }

    if (this.#slot?.anchor !== this.#resolution.element || !this.#slot.element.isConnected) {
      this.#detachFromSlot();
      const slot = getOrCreateSlot(this.#resolution.element, this.#placement);
      if (!slot) {
        this.#setStatus('pending');
        return this.snapshot();
      }
      this.#slot = slot;
    }

    if (!this.#element || this.#element.ownerDocument !== this.#resolution.document) {
      this.#element?.remove();
      this.#element = this.#options.createElement(this.#resolution.document);
      this.#element.dataset.nspPlacementOwner = this.#options.ownerId;
    }
    this.#slot.members.set(this, {
      element: this.#element,
      ownerId: this.#options.ownerId,
      priority: this.#options.priority ?? 0,
    });
    sortSlot(this.#slot);
    this.#setStatus('placed');
    return this.snapshot();
  }

  dispose(): void {
    if (this.#status === 'disposed') return;
    this.#options.signal?.removeEventListener('abort', this.#handleAbort);
    if (this.#options.observation !== 'manual') {
      readContext(this.#options.context).hostDocument.removeEventListener('load', this.#handleDocumentChange, true);
    }
    for (const observer of this.#observers) observer.disconnect();
    this.#observers = [];
    this.#observedDocuments.clear();
    this.#detachFromSlot();
    this.#element?.remove();
    this.#element = undefined;
    this.#setStatus('disposed');
  }

  #setStatus(status: NetSuitePlacementLeaseStatus): void {
    const changed = this.#status !== status;
    this.#status = status;
    if (changed) this.#options.onChange?.(this.snapshot());
    const availability: NetSuitePlacementAvailability | undefined = status === 'placed'
      ? 'available'
      : status === 'pending'
        ? 'pending'
        : status === 'unsupported'
          ? 'unsupported'
          : status === 'ambiguous' ? 'ambiguous' : undefined;
    if (availability && availability !== this.#lastAvailability) {
      this.#lastAvailability = availability;
      this.#options.onAvailability?.(availability, this.snapshot());
    }
  }

  #detachFromSlot(): void {
    if (!this.#slot) return;
    this.#slot.members.delete(this);
    this.#element?.remove();
    removeEmptySlot(this.#slot);
    this.#slot = undefined;
  }

  #observeCurrentDocuments(): void {
    if (!this.#started || this.#status === 'disposed' || this.#options.observation === 'manual') return;
    const context = readContext(this.#options.context);
    const documents = new Set<Document>([context.hostDocument]);
    if (context.contentDocument) documents.add(context.contentDocument);
    const unchanged = documents.size === this.#observedDocuments.size
      && Array.from(documents).every((document) => this.#observedDocuments.has(document));
    if (unchanged) return;

    for (const observer of this.#observers) observer.disconnect();
    this.#observers = [];
    this.#observedDocuments = documents;
    for (const observedDocument of documents) {
      if (!observedDocument.documentElement) continue;
      const observer = new MutationObserver(this.#handleDocumentChange);
      observer.observe(observedDocument.documentElement, { childList: true, subtree: true, attributes: true });
      this.#observers.push(observer);
    }
  }

  #handleDocumentChange = (): void => {
    if (this.#scheduled || this.#status === 'disposed') return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      this.reconcile();
    });
  };

  #handleAbort = (): void => {
    this.dispose();
  };
}

export function createNetSuitePlacementLease(options: NetSuitePlacementLeaseOptions): NetSuitePlacementLease {
  return new NetSuitePlacementLease(options).start();
}
