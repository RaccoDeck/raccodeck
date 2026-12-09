// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closeUatCompanion,
  isUatCompanionOpen,
  openUatCompanion,
} from '../src/core/ui-kit/uat-companion';

describe('In-Page UAT Companion', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    closeUatCompanion();
  });

  it('mounts the UAT companion in a managed ShadowSurface with detected UI mode', () => {
    // Simulate Redwood class on body
    document.body.className = 'uir-theme-redwood';

    const handle = openUatCompanion({ document });
    expect(isUatCompanionOpen()).toBe(true);

    const surface = document.querySelector('[data-nsp-shadow-surface]');
    expect(surface).not.toBeNull();
    const shadow = surface?.shadowRoot;
    expect(shadow).not.toBeNull();

    const panel = shadow?.querySelector('[data-testid="uat-companion-panel"]');
    expect(panel).not.toBeNull();

    // Redwood detected pill
    const detectedPill = shadow?.querySelector('.nsp-uat-detected-pill');
    expect(detectedPill?.textContent).toBe('REDWOOD UI');

    // Feature select populated
    const select = shadow?.querySelector<HTMLSelectElement>('[data-testid="uat-feature-select"]');
    expect(select).not.toBeNull();
    expect(select!.options.length).toBeGreaterThan(50);

    // Close
    handle.close();
    expect(isUatCompanionOpen()).toBe(false);
    expect(document.querySelector('[data-nsp-shadow-surface]')).toBeNull();
  });

  it('updates architecture box and checklist according to selected feature and style filter', () => {
    const handle = openUatCompanion({ document, initialFeatureId: 'field-id-overlay' });
    const shadow = document.querySelector('[data-nsp-shadow-surface]')?.shadowRoot!;

    // field-id-overlay is DOM dependent
    const archBox = shadow.querySelector('[data-testid="uat-arch-box"]');
    expect(archBox).not.toBeNull();
    expect(archBox?.textContent).toContain('DOM & CSS Dependent');

    // Checklist has items
    const checklist = shadow.querySelector('[data-testid="uat-checklist"]');
    expect(checklist).not.toBeNull();
    const items = checklist?.querySelectorAll('.nsp-uat-item');
    expect(items?.length).toBeGreaterThan(0);

    // Check first item
    const firstCheckbox = items![0].querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(firstCheckbox?.checked).toBe(false);
    firstCheckbox?.click();

    const progressCount = shadow.querySelector('[data-testid="uat-progress-count"]');
    expect(progressCount?.textContent).toMatch(/1 \/ \d+ \(\d+%\)/);

    // Switch feature to a Command Center isolated feature (export-history-audit)
    handle.selectFeature('export-history-audit');
    const updatedArchBox = shadow.querySelector('[data-testid="uat-arch-box"]');
    expect(updatedArchBox?.textContent).toContain('Command Center Isolated');

    handle.close();
  });

  it('generates a structured Markdown UAT report on copy click', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: writeTextMock,
      },
      configurable: true,
    });

    const handle = openUatCompanion({ document, initialFeatureId: 'field-id-overlay' });
    const shadow = document.querySelector('[data-nsp-shadow-surface]')?.shadowRoot!;

    const copyBtn = shadow.querySelector<HTMLButtonElement>('[data-testid="uat-copy-report-btn"]');
    expect(copyBtn).not.toBeNull();

    await copyBtn?.click();

    expect(writeTextMock).toHaveBeenCalledTimes(1);
    const reportText: string = writeTextMock.mock.calls[0][0];
    expect(reportText).toContain('### Self-reported checklist: Field ID Overlay (`field-id-overlay`)');
    expect(reportText).toContain('Requested UI filter');
    expect(reportText).toContain('Detected shell hint');
    expect(reportText).toContain('Report date');
    expect(reportText).toContain('0 /');
    expect(reportText).toContain('steps marked by user');
    expect(reportText).toContain('- [ ]');
    expect(reportText).toContain('Unchecked steps remain unvalidated');
    expect(reportText).not.toContain('steps passed');
    expect(reportText).not.toContain('Tested UI Style');
    expect(reportText).toContain('DOM Architecture');
    expect(reportText).toContain('Checklist Results');

    shadow.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
    await copyBtn?.click();
    const checkedReport: string = writeTextMock.mock.calls[1][0];
    expect(checkedReport).toContain('1 /');
    expect(checkedReport).toContain('- [x]');
    expect(checkedReport).toContain('not automatic qualification evidence');
    expect(checkedReport).not.toContain('steps passed');

    handle.close();
  });
});
