import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { runCollectionStorageMutation } from '../../core/storage/collection-storage-client';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { RecordTabPresetsPanel } from './RecordTabPresetsPanel';
import {
  RECORD_TAB_PRESETS_STORAGE_KEY,
  type TabPreset,
  type TabPresetItem,
} from './storage-schema';

export type { TabPreset, TabPresetItem } from './storage-schema';

export const STORAGE_KEY = RECORD_TAB_PRESETS_STORAGE_KEY;

export const DEFAULT_PRESETS: TabPreset[] = [
  {
    id: 'preset-month-end-billing',
    name: 'Month-End Billing & Invoicing',
    description: 'Core billing search, open sales orders, and customer invoice runs',
    color: '#2563eb',
    createdAt: new Date().toISOString(),
    tabs: [
      {
        id: 'tab-1',
        title: 'Sales Orders Pending Billing',
        url: 'https://system.netsuite.com/app/accounting/transactions/transactionlist.nl?Transaction_TYPE=SalesOrd&status=SalesOrd:B',
        recordType: 'Sales Order',
      },
      {
        id: 'tab-2',
        title: 'Invoice History & Generation',
        url: 'https://system.netsuite.com/app/accounting/transactions/custinvc.nl',
        recordType: 'Invoice',
      },
    ],
  },
  {
    id: 'preset-inventory-ops',
    name: 'Inventory Operations',
    description: 'Assembly items, item receipts, and transfer orders',
    color: '#059669',
    createdAt: new Date().toISOString(),
    tabs: [
      {
        id: 'tab-3',
        title: 'Assembly Items List',
        url: 'https://system.netsuite.com/app/common/item/itemlist.nl?itemtype=Assembly',
        recordType: 'Item',
      },
      {
        id: 'tab-4',
        title: 'Pending Item Receipts',
        url: 'https://system.netsuite.com/app/accounting/transactions/itemrcpt.nl',
        recordType: 'Item Receipt',
      },
    ],
  },
];

export async function loadPresets(): Promise<TabPreset[]> {
  try {
    if (typeof browser !== 'undefined' && browser.storage?.local) {
      const data = await browser.storage.local.get(STORAGE_KEY);
      if (Array.isArray(data[STORAGE_KEY])) {
        return data[STORAGE_KEY] as TabPreset[];
      }
    } else if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) as TabPreset[];
    }
  } catch {
    // fallback
  }
  return DEFAULT_PRESETS;
}

export async function savePresets(presets: TabPreset[]): Promise<boolean> {
  try {
    if (typeof browser !== 'undefined' && browser.storage?.local) {
      await runCollectionStorageMutation({
        presets,
        type: 'record-tab-presets.replace',
      });
      return true;
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function openPreset(
  preset: TabPreset,
  sourceUrl = location.href,
  opener: Pick<Window, 'open'> = window,
): number {
  let opened = 0;
  for (const tab of preset.tabs) {
    if (tab.url) {
      try {
        const source = new URL(sourceUrl);
        const url = new URL(tab.url, source);
        if (isNetSuiteHostname(url.hostname) && isNetSuiteHostname(source.hostname)) {
          opener.open(url.href, '_blank', 'noopener,noreferrer');
          opened++;
        }
      } catch {
        // ignore invalid URL
      }
    }
  }
  return opened;
}

export const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'record-tab-presets', context });
  },
  onEnable(context) {
    context.reportState?.('running');
  },
  onPageLoad(context) {
    context.reportState?.('running');
  },
  onDisable() {},
  async renderPanel(container: HTMLElement, context: FeatureContext, helpers: FeaturePanelHelpers) {
    container.innerHTML = '';
    const ownerDocument = container.ownerDocument;
    const ownerWindow = ownerDocument.defaultView ?? window;
    const contentDocument = context.uiAdapter?.contentDocument ?? ownerDocument;
    const sourceUrl = (() => {
      try {
        const url = new URL(contentDocument.location?.href);
        return isNetSuiteHostname(url.hostname) && /^\/app\//i.test(url.pathname) ? url.href : context.url;
      } catch {
        return context.url;
      }
    })();

    const presets = await loadPresets();

    const pageTitleElem = contentDocument.querySelector('.uir-page-title .title, .title_records') ?? contentDocument.querySelector('h1, title');
    const defaultTitle = (pageTitleElem?.textContent || contentDocument.title || 'Current Page').replace(/\s+/g, ' ').trim();

    const root = createRoot(container);
    context.scope?.add(() => {
      root.unmount();
    });

    flushSync(() => {
      root.render(
        React.createElement(RecordTabPresetsPanel, {
          initialPresets: presets,
          sourceUrl,
          defaultTitle,
          ownerWindow,
          onSavePresets: savePresets,
          onStatus: helpers.setStatus,
        }),
      );
    });
  },
};

export default entry;
