// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { loadWorkflowFinderItems, workflowIdFromUrl } from '../src/modules/workflow-field-finder/module.entry';

describe('workflow field finder source loading', () => {
  it('loads current workflow states, transitions, and actions read-only', async () => {
    const responses = new Map<string, { json?: unknown; text?: string }>([
      ['/app/common/workflow/setup/nextgen/data/workflowdesktopdata.nl?id=9&path=structure&e=T', {
        json: { states: [{ key: '3', name: 'Pending' }], transition: [{ key: '7', name: 'Approve' }] },
      }],
      ['/app/common/workflow/setup/workflowstate.nl?workflow=9&id=3&xml=T', {
        text: '<record><machine name="actions"><line><actionid>11</actionid><actionname>Set status</actionname><actiontypename>Set Field Value</actiontypename><actionurl>/app/common/workflow/setup/workflowaction.nl?</actionurl></line></machine></record>',
      }],
    ]);
    const fetcher = async (input: string) => {
      const response = responses.get(input);
      return { ok: Boolean(response), json: async () => response?.json, text: async () => response?.text || '' };
    };

    const items = await loadWorkflowFinderItems('9', fetcher);

    expect(items).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'state', id: '3', label: 'Pending' }),
      expect.objectContaining({ kind: 'transition', id: '7', label: 'Approve' }),
      expect.objectContaining({ kind: 'action', id: '11', label: 'Set status' }),
    ]));
  });

  it('resolves workflow IDs only from the supported route-specific parameter', () => {
    expect(workflowIdFromUrl('https://example.app.netsuite.com/app/common/workflow/setup/workflow.nl?id=9')).toBe('9');
    expect(workflowIdFromUrl('https://example.app.netsuite.com/app/common/workflow/setup/workflowmanager.nl?id=9')).toBe('9');
    expect(workflowIdFromUrl('https://example.app.netsuite.com/app/common/workflow/setup/nextgen/workflowdesktop.nl?id=9')).toBe('9');
    expect(workflowIdFromUrl('https://example.app.netsuite.com/app/common/workflow/setup/workflowstate.nl?workflow=9&id=3')).toBe('9');
    expect(workflowIdFromUrl('https://example.app.netsuite.com/app/common/workflow/setup/workflowaction.nl?workflow=9&id=11')).toBe('9');
    expect(workflowIdFromUrl('https://example.app.netsuite.com/app/common/workflow/setup/workflowstate.nl?id=3')).toBeUndefined();
    expect(workflowIdFromUrl('https://example.app.netsuite.com/app/common/workflow/setup/workflowaction.nl?id=11')).toBeUndefined();
    expect(workflowIdFromUrl('https://example.app.netsuite.com/app/common/workflow/setup/nextgen/data/workflowdesktopdata.nl?id=9')).toBeUndefined();
    expect(workflowIdFromUrl('https://example.app.netsuite.com/app/common/workflow/setup/workflowlist.nl?id=9')).toBeUndefined();
    expect(workflowIdFromUrl('https://example.app.netsuite.com/app/common/entity/custjob.nl?id=9')).toBeUndefined();
  });
});
