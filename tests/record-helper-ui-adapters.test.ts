// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getQuickActionContext } from '../src/core/quick-actions';
import copyRecordIdEntry from '../src/modules/copy-record-id/module.entry';
import { copyRecordIdManifest } from '../src/modules/copy-record-id/module.manifest';
import contextualActionsToolbarEntry from '../src/modules/contextual-actions-toolbar/module.entry';
import { contextualActionsToolbarManifest } from '../src/modules/contextual-actions-toolbar/module.manifest';
import moreRecordActionsEntry from '../src/modules/more-record-actions/module.entry';
import { moreRecordActionsManifest } from '../src/modules/more-record-actions/module.manifest';
import recordDirectNavigatorEntry from '../src/modules/record-direct-navigator/module.entry';
import { recordDirectNavigatorManifest } from '../src/modules/record-direct-navigator/module.manifest';
import quickLoadRecordEntry from '../src/modules/quick-load-record/module.entry';
import { quickLoadRecordManifest } from '../src/modules/quick-load-record/module.manifest';

const NEXT_URL = 'https://td3050000.app.netsuite.com/next/sales-order/6606';

function createNextContext(url = NEXT_URL) {
  document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
  const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
  return {
    contentDocument,
    context: { uiAdapter: resolveNetSuiteUiAdapter(document), url },
  };
}

describe('record helper UI adapters', () => {
  afterEach(async () => {
    const context = { url: NEXT_URL };
    await copyRecordIdEntry.onDisable?.(context);
    await quickLoadRecordEntry.onDisable?.(context);
    await moreRecordActionsEntry.onDisable?.(context);
    document.documentElement.innerHTML = '<head></head><body></body>';
    vi.restoreAllMocks();
  });

  it('extracts a native Next record ID without mounting the retired standalone Copy ID overlay', async () => {
    const { contentDocument, context } = createNextContext();

    await copyRecordIdEntry.onPageLoad?.(context);

    expect(getQuickActionContext(context.url, contentDocument).recordId).toBe('6606');
    expect(document.querySelector('#nsp-copy-record-id-btn')).toBeNull();
    expect(contentDocument.querySelector('#nsp-copy-record-id-btn')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-owner="copy-record-id"]')).toBeNull();
    expect(copyRecordIdManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(copyRecordIdManifest.requiredUiCapabilities).toEqual(['host-document', 'overlay-host']);
  });

  it('keeps the retired Copy ID module free of route-owned controls', async () => {
    const { context } = createNextContext();

    await copyRecordIdEntry.onPageLoad?.(context);

    const customerContext = {
      ...context,
      url: 'https://td3050000.app.netsuite.com/next/customer/1234',
    };
    await copyRecordIdEntry.onPageLoad?.(customerContext);

    expect(document.querySelectorAll('#nsp-copy-record-id-btn')).toHaveLength(0);

    await copyRecordIdEntry.onPageLoad?.({
      ...context,
      url: 'https://td3050000.app.netsuite.com/next/home',
    });

    expect(document.querySelector('#nsp-copy-record-id-btn')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-owner="copy-record-id"]')).toBeNull();
  });

  it('retires Quick Load Record behind the canonical direct navigator', () => {
    expect(quickLoadRecordEntry).toBe(recordDirectNavigatorEntry);
    expect(quickLoadRecordManifest.riskLevel).toBe(recordDirectNavigatorManifest.riskLevel);
    expect(quickLoadRecordManifest.netSuiteApis).toEqual([]);
    expect(quickLoadRecordManifest.uiSupport).toEqual({
      classic: 'not-applicable',
      redwood: 'not-applicable',
      next: 'not-applicable',
    });
    expect(quickLoadRecordManifest.requiredUiCapabilities).toEqual([]);
  });

  it('retires More Record Actions behind the canonical contextual toolbar', () => {
    expect(moreRecordActionsEntry).toBe(contextualActionsToolbarEntry);
    expect(moreRecordActionsManifest.riskLevel).toBe(contextualActionsToolbarManifest.riskLevel);
    expect(moreRecordActionsManifest.netSuiteApis).toEqual([]);
    expect(moreRecordActionsManifest.uiSupport).toEqual({
      classic: 'not-applicable',
      redwood: 'not-applicable',
      next: 'not-applicable',
    });
    expect(moreRecordActionsManifest.requiredUiCapabilities).toEqual([]);
  });
});
