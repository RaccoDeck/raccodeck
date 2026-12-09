import { browser } from 'wxt/browser';

export interface BrowserSessionStorageArea {
  get(keys?: null | string | string[]): Promise<Record<string, unknown>>;
  remove(keys: string | string[]): Promise<void>;
  set(items: Record<string, unknown>): Promise<void>;
}

export class BrowserSessionStorageMutationExecutor implements BrowserSessionStorageArea {
  constructor(private readonly storage: BrowserSessionStorageArea) {}

  get(keys?: null | string | string[]): Promise<Record<string, unknown>> {
    return this.storage.get(keys);
  }

  remove(keys: string | string[]): Promise<void> {
    return this.storage.remove(keys);
  }

  set(items: Record<string, unknown>): Promise<void> {
    return this.storage.set(items);
  }
}

export function getBrowserSessionStorage(): BrowserSessionStorageArea | undefined {
  const storage = (browser as unknown as {
    storage?: { session?: BrowserSessionStorageArea };
  } | undefined)?.storage?.session;
  return storage ? new BrowserSessionStorageMutationExecutor(storage) : undefined;
}
