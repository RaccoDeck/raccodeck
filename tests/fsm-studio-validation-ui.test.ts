// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { mountFsmStudio } from '../src/modules/nextservice-config-json/studio';

describe('FSM Studio Validation Tab UI', () => {
  it('renders the validation tab and displays detected dependencies', async () => {
    const root = document.createElement('div');
    document.body.appendChild(root);

    const source = JSON.stringify({
      work: {
        element: {
          custbody_fsm_warranty: { label: 'Warranty' },
        },
      },
      record: 'customrecord_asset',
    });

    const studio = mountFsmStudio(root, { source });

    const valTab = root.querySelector<HTMLButtonElement>('[data-testid="fsm-validation-view"]');
    expect(valTab).toBeTruthy();

    valTab?.click();

    expect(root.textContent).toContain('NetSuite Dependency Validation');
    expect(root.textContent).toContain('custbody_fsm_warranty');
    expect(root.textContent).toContain('customrecord_asset');

    const checkBtn = root.querySelector<HTMLButtonElement>('[data-testid="fsm-validate-account-btn"]');
    expect(checkBtn).toBeTruthy();

    // Verify French localization
    studio.refreshLocale('fr');
    expect(root.textContent).toContain('Validation des Dépendances NetSuite');

    studio.dispose();
    root.remove();
  });
});
