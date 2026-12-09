import { AsyncLocalStorage } from 'node:async_hooks';

export class UiFixtureDisposedError extends Error {
  constructor() { super('UI fixture owner has been disposed.'); this.name = 'UiFixtureDisposedError'; }
}

const owners = new AsyncLocalStorage<UiFixtureLifetime>();

export class UiFixtureLifetime {
  private alive = true;
  private readonly controller = new AbortController();
  private readonly pendingWork = new Set<Promise<unknown>>();
  readonly signal = this.controller.signal;

  assertActive(): void { if (!this.alive) throw new UiFixtureDisposedError(); }
  dispose(): void { if (!this.alive) return; this.alive = false; this.controller.abort(); }
  run<T>(operation: () => T): T { this.assertActive(); return owners.run(this, operation); }
  async wait<T>(operation: () => T | PromiseLike<T>): Promise<T> {
    this.assertActive();
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const finish = (accept: boolean, value: unknown) => {
        if (settled) return;
        settled = true;
        this.signal.removeEventListener('abort', abort);
        if (accept) resolve(value as T); else reject(value);
      };
      const abort = () => finish(false, new UiFixtureDisposedError());
      this.signal.addEventListener('abort', abort, { once: true });
      try {
        Promise.resolve(operation()).then(value => {
          if (settled) return;
          try { this.assertActive(); finish(true, value); } catch (error) { finish(false, error); }
        }, error => finish(false, error));
      } catch (error) { finish(false, error); }
    });
  }
  track<T>(work: Promise<T>): Promise<T> {
    this.pendingWork.add(work);
    void work.then(() => this.pendingWork.delete(work), () => this.pendingWork.delete(work));
    return work;
  }
  async drain(): Promise<void> { await Promise.allSettled([...this.pendingWork]); }
  delay(milliseconds = 0): Promise<void> {
    this.assertActive();
    return new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); this.signal.removeEventListener('abort', abort); reject(new UiFixtureDisposedError()); };
      const timer = setTimeout(() => {
        this.signal.removeEventListener('abort', abort);
        try { this.assertActive(); resolve(); } catch (error) { reject(error); }
      }, milliseconds);
      this.signal.addEventListener('abort', abort, { once: true });
    });
  }
}

export function currentUiFixture(): UiFixtureLifetime {
  const owner = owners.getStore();
  if (!owner) throw new Error('UI fixture owner was not captured before the first await.');
  owner.assertActive();
  return owner;
}

export function fixtureAwait<T>(operation: () => T | PromiseLike<T>): Promise<T> {
  return currentUiFixture().wait(operation);
}

/** Delegate actual Vitest registration; retain its complete typed API and each rows. */
export function withUiFixtureTests<T extends object>(testApi: T, capture: () => UiFixtureLifetime): T {
  return new Proxy(testApi, {
    apply(target, receiver, args: unknown[]) {
      if (typeof target !== 'function') throw new TypeError('Expected the real test registration function.');
      const delegated = args.map((argument) => typeof argument !== 'function' ? argument : function (this: unknown, ...values: unknown[]) {
        const owner = capture();
        return owner.run(() => Reflect.apply(argument, this, values));
      });
      return Reflect.apply(target, receiver, delegated);
    },
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (property !== 'each' || typeof value !== 'function') return value;
      return (...rows: unknown[]) => withUiFixtureTests(Reflect.apply(value, target, rows), capture);
    },
  });
}
