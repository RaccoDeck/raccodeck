// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import timesheetUtilisationHelperEntry from '../src/modules/timesheet-utilisation-helper/module.entry';
import { timesheetUtilisationHelperManifest } from '../src/modules/timesheet-utilisation-helper/module.manifest';

const TIMESHEET_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/timebill.nl';

afterEach(() => {
  document.documentElement.innerHTML = '';
});

describe('timesheet utilisation UI adapter', () => {
  it('summarizes embedded Classic rows while rendering only in the Next host panel', () => {
    expect(timesheetUtilisationHelperManifest.uiSupport).toEqual({
      classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat',
    });
    expect(timesheetUtilisationHelperManifest.requiredUiCapabilities)
      .toEqual(['content-document', 'route-lifecycle']);
    document.body.dataset.pageTheme = 'next';
    const frame = document.createElement('iframe');
    frame.id = 'classicIframe';
    document.body.append(frame);
    const contentDocument = frame.contentDocument!;
    contentDocument.body.innerHTML = `
      <table id="time"><caption>Weekly Time</caption>
        <thead><tr><th>Date</th><th>Project</th><th>Task</th><th>Hours</th><th>Billable</th></tr></thead>
        <tbody><tr><td>2026-08-19</td><td>Project Next</td><td>UAT</td><td>7.5</td><td>Yes</td></tr></tbody>
      </table>`;
    const container = document.createElement('section');
    document.body.append(container);

    timesheetUtilisationHelperEntry.renderPanel?.(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: TIMESHEET_URL,
    }, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(container.textContent).toContain('Project Next');
    expect(container.textContent).toContain('7.5');
    expect(contentDocument.querySelector('.toolbar')).toBeNull();
    expect(container.querySelector('table')?.ownerDocument).toBe(document);
  });
});
