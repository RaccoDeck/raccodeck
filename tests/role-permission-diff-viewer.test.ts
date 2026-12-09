// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeRoleDiff,
  entry,
  STANDARD_ROLES,
} from '../src/modules/role-permission-diff-viewer/module.entry';
import { rolePermissionDiffViewerManifest } from '../src/modules/role-permission-diff-viewer/module.manifest';

describe('role-permission-diff-viewer module', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });
  afterEach(() => vi.restoreAllMocks());

  it('ships default-off', () => {
    expect(rolePermissionDiffViewerManifest.defaultEnabled).toBe(false);
    expect(rolePermissionDiffViewerManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(rolePermissionDiffViewerManifest.requiredUiCapabilities).toEqual(['overlay-host']);
  });

  it('computes role permission differences between Administrator and Accountant', () => {
    const admin = STANDARD_ROLES[0];
    const accountant = STANDARD_ROLES[1];

    const diffs = computeRoleDiff(admin, accountant);
    expect(diffs.length).toBeGreaterThan(10);

    const suiteScriptDiff = diffs.find((d) => d.name === 'SuiteScript');
    expect(suiteScriptDiff).toBeDefined();
    expect(suiteScriptDiff?.levelA).toBe('Full');
    expect(suiteScriptDiff?.levelB).toBe('None');
    expect(suiteScriptDiff?.status).toBe('different_level');

    const invoicesDiff = diffs.find((d) => d.name === 'Invoices');
    expect(invoicesDiff?.levelA).toBe('Full');
    expect(invoicesDiff?.levelB).toBe('Edit');
    expect(invoicesDiff?.status).toBe('different_level');
  });

  it('identifies identical permissions when comparing same role', () => {
    const admin = STANDARD_ROLES[0];
    const diffs = computeRoleDiff(admin, admin);

    expect(diffs.every((d) => d.status === 'identical')).toBe(true);
  });

  it('renders interactive panel with selectors, diff table, and filters', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const helpers = {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    };

    entry.renderPanel?.(container, {
      url: window.location.href,
      settings: {},
    }, helpers);

    const panel = container.querySelector('[data-testid="role-permission-diff-panel"]');
    expect(panel).not.toBeNull();
    expect(panel?.getAttribute('data-result-source')).toBe('illustrative-role-profiles');
    expect(panel?.getAttribute('data-result-state')).toBe('estimated');
    expect(container.querySelector('[data-testid="role-diff-source-notice"]')?.textContent).toContain('illustrative');
    expect(container.textContent).not.toContain('Instant SOX');
    expect(container.textContent).not.toContain('Comparison / Custom');
    expect(container.querySelectorAll('select option')).toHaveLength(6);
    expect(Array.from(container.querySelectorAll('select option')).every((option) => option.textContent?.includes('illustrative'))).toBe(true);

    const selectA = container.querySelector('[data-testid="role-diff-select-a"]');
    expect(selectA).not.toBeNull();

    const selectB = container.querySelector('[data-testid="role-diff-select-b"]');
    expect(selectB).not.toBeNull();

    const diffOnlyCheck = container.querySelector('[data-testid="role-diff-only-checkbox"]') as HTMLInputElement;
    expect(diffOnlyCheck).not.toBeNull();
    expect(diffOnlyCheck.checked).toBe(true);
  });

  it('labels the downloadable five-column CSV as illustrative while retaining IDs and permission values', async () => {
    const blobs: Blob[] = [];
    const downloads: string[] = [];
    vi.spyOn(window.URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob as Blob); return 'blob:synthetic-role-csv'; });
    vi.spyOn(window.URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloads.push(this.download); });
    const container = document.createElement('div');
    document.body.append(container);
    const helpers = { close: vi.fn(), openFeature: vi.fn().mockResolvedValue(undefined), setBusy: vi.fn(), setStatus: vi.fn() };
    entry.renderPanel?.(container, { url: window.location.href, settings: {} }, helpers);
    const selectB = container.querySelector<HTMLSelectElement>('[data-testid="role-diff-select-b"]')!;
    selectB.value = 'sales-rep';
    selectB.dispatchEvent(new Event('change'));
    container.querySelector<HTMLButtonElement>('[data-testid="role-diff-export-csv"]')!.click();
    const csv = await blobs[0].text();
    expect(downloads).toEqual(['netsuite_role_diff_administrator_vs_sales-rep.csv']);
    expect(csv.split('\n')[0]).toBe('Category,Permission Name,Administrator (illustrative),Sales Representative (illustrative),Status');
    expect(csv.split('\n')).toHaveLength(computeRoleDiff(STANDARD_ROLES[0], STANDARD_ROLES[2]).length + 1);
    expect(csv).toContain('"Transactions","Sales Orders","Full","Create","different_level"');
    expect(helpers.setStatus).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('illustrative') }));
  });

  it('renders a shell-agnostic panel exclusively in its owner document', () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next"><iframe id="panelFrame"></iframe></body>`;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);

    entry.renderPanel?.(container, { url: 'https://td3050000.app.netsuite.com/next/sales-order/6606' }, {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    expect(panelDocument.querySelector('[data-testid="role-permission-diff-panel"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="role-permission-diff-panel"]')).toBeNull();
  });
});
