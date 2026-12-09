export type LifecycleDisposable = () => Promise<void> | void;

export class LifecycleScope {
  readonly #abortController = new AbortController();
  readonly #disposables: LifecycleDisposable[] = [];
  #disposePromise: Promise<void> | undefined;

  get disposed(): boolean {
    return Boolean(this.#disposePromise);
  }

  get signal(): AbortSignal {
    return this.#abortController.signal;
  }

  add(disposable: LifecycleDisposable): LifecycleDisposable {
    if (this.disposed) {
      void Promise.resolve().then(disposable).catch(() => undefined);
      return disposable;
    }
    this.#disposables.push(disposable);
    return disposable;
  }

  listen(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): LifecycleDisposable {
    target.addEventListener(type, listener, options);
    return this.add(() => target.removeEventListener(type, listener, options));
  }

  observe(observer: MutationObserver, target: Node, options: MutationObserverInit): MutationObserver {
    observer.observe(target, options);
    this.add(() => observer.disconnect());
    return observer;
  }

  interval(callback: TimerHandler, delay?: number): number {
    const id = window.setInterval(callback, delay);
    this.add(() => window.clearInterval(id));
    return id;
  }

  timeout(callback: TimerHandler, delay?: number): number {
    const id = window.setTimeout(callback, delay);
    this.add(() => window.clearTimeout(id));
    return id;
  }

  trackNode<T extends Node>(node: T): T {
    this.add(() => {
      node.parentNode?.removeChild(node);
    });
    return node;
  }

  async dispose(): Promise<void> {
    if (this.#disposePromise) return this.#disposePromise;
    this.#disposePromise = (async () => {
      this.#abortController.abort();
      for (const dispose of this.#disposables.splice(0).reverse()) {
        try {
          await dispose();
        } catch {
          // One faulty disposable must not retain the remaining resources.
        }
      }
    })();
    return this.#disposePromise;
  }
}
