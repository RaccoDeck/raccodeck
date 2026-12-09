import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const executeMock = vi.hoisted(() => vi.fn());
const browserMock = vi.hoisted(() => ({
  runtime: { id: 'extension-id' },
  userScripts: { execute: executeMock },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  PAGE_WRITE_OPERATION_REQUEST,
  PAGE_WRITE_OPERATION_SOURCE,
  type PageWriteOperationRequest,
} from '../src/core/messaging/page-write-operations';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';

const PAGE_URL = 'https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=7';

function request(): PageWriteOperationRequest {
  return {
    correlationId: 'nsp_write_timeout_case',
    operation: {
      afterValue: 'after',
      beforeValue: 'before',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '7',
      recordType: 'customrecord_example',
      url: PAGE_URL,
    },
    pageUrl: PAGE_URL,
    source: PAGE_WRITE_OPERATION_SOURCE,
    timeoutMs: 1_000,
    type: PAGE_WRITE_OPERATION_REQUEST,
  };
}

describe('page-write timeout and result validation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    executeMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns a bounded timeout failure when MAIN execution never settles', async () => {
    executeMock.mockReturnValue(new Promise(() => undefined));
    const pending = runPageWriteOperationInBackground(request(), {
      frameId: 0,
      id: 'extension-id',
      tab: { id: 42, url: PAGE_URL },
      url: PAGE_URL,
    });

    await vi.advanceTimersByTimeAsync(1_251);

    await expect(pending).resolves.toMatchObject({
      correlationId: 'nsp_write_timeout_case',
      result: { ok: false, error: expect.stringContaining('timed out') },
    });
  });

  it('rejects malformed results returned by the injected runner', async () => {
    executeMock.mockResolvedValue([{
      documentId: 'document-1',
      frameId: 0,
      result: { unexpected: true },
    }]);

    await expect(runPageWriteOperationInBackground(request(), {
      frameId: 0,
      id: 'extension-id',
      tab: { id: 42, url: PAGE_URL },
      url: PAGE_URL,
    })).resolves.toMatchObject({
      result: { ok: false, error: expect.stringContaining('invalid result') },
    });
  });
});
