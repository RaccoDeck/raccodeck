// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const launchFeatureMock = vi.hoisted(() =>
  vi.fn(async () => ({ ok: true })),
);

vi.mock('../src/core/content-orchestrator', () => ({
  launchFeature: launchFeatureMock,
}));

import { openWorkbench } from '../src/core/ui-kit/workbench';

const NETSUITE_URL =
  'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=79&e=T';

describe('Workbench launch boundary', () => {
  beforeEach(() => {
    launchFeatureMock.mockClear();
  });

  it('routes legacy Workbench entry points through the central launch service', async () => {
    openWorkbench({
      context: {
        frame: { isTopFrame: true },
        panelInput: { query: 'SELECT id FROM transaction' },
        url: NETSUITE_URL,
      },
      initialFeatureId: 'suiteql-scratchpad-readonly',
    });
    await Promise.resolve();

    expect(launchFeatureMock).toHaveBeenCalledWith(
      'suiteql-scratchpad-readonly',
      NETSUITE_URL,
      { isTopFrame: true },
      { panelInput: { query: 'SELECT id FROM transaction' } },
    );
    expect(document.getElementById('nsp-command-center')).toBeNull();
  });
});
