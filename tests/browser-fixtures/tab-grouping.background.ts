/** Source-level fixture, not a production message receiver or activation path.
 * The disposable runner aliases wxt/browser only to the native Chrome API. */
import { browser } from 'wxt/browser';
import { LifecycleScope } from '../../src/core/lifecycle-scope';
import type { FeatureContext } from '../../src/core/feature-contract';
import tabGrouping from '../../src/modules/tab-grouping/module.entry';

type NativeGroupEvent = { kind: 'created' | 'updated' | 'removed'; id: number; windowId: number; title?: string };
const events: NativeGroupEvent[] = [];
const errors: string[] = [];
let scope: LifecycleScope | undefined;
let context: FeatureContext | undefined;

// Observe events without wrapping/replacing any grouping or window API.
browser.tabGroups.onCreated.addListener((group) => {
  events.push({ kind: 'created', id: group.id, windowId: group.windowId, title: group.title });
});
browser.tabGroups.onUpdated.addListener((group) => {
  events.push({ kind: 'updated', id: group.id, windowId: group.windowId, title: group.title });
});
browser.tabGroups.onRemoved.addListener((group) => {
  events.push({ kind: 'removed', id: group.id, windowId: group.windowId, title: group.title });
});
globalThis.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
  errors.push(event.reason instanceof Error ? event.reason.message : String(event.reason));
});

Object.assign(globalThis, {
  tabGroupingFixture: {
    protocol: 'nsp-tab-grouping-source-fixture-v1',
    async enable() {
      if (scope) throw new Error('The source fixture is already enabled.');
      scope = new LifecycleScope();
      context = { url: browser.runtime.getURL(''), scope, settings: {
        detachNonNetSuiteTabs: false, useAccountInitials: false,
      } };
      await tabGrouping.onEnable?.(context);
    },
    async disable() {
      if (!context) return;
      await tabGrouping.onDisable?.(context);
      await scope?.dispose();
      scope = undefined; context = undefined;
    },
    async snapshot() {
      const [windows, groups, tabs] = await Promise.all([
        browser.windows.getAll({ populate: false }), browser.tabGroups.query({}), browser.tabs.query({}),
      ]);
      return {
        windows: windows.map(({ id, type }) => ({ id, type })),
        groups: groups.map(({ id, windowId, title, color }) => ({ id, windowId, title, color })),
        tabs: tabs.map(({ id, windowId, groupId, status, url }) => ({ id, windowId, groupId, status, url })),
        events: [...events], errors: [...errors],
      };
    },
  },
});
