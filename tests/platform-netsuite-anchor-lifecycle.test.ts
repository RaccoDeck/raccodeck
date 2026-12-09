// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultNetSuiteAnchorRegistry } from '../src/platform/netsuite/anchor-registry';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';
import { createNetSuitePlacementLease } from '../src/platform/netsuite/placement-lease';

const HOME_URL = 'https://1234567.app.netsuite.com/next/home';

function loadProfileFixture(): void {
  document.documentElement.innerHTML = readFileSync(
    join('tests', 'fixtures', 'netsuite-next-profile-spa-pilot.html'),
    'utf8',
  );
}

function createProfileDialog(label: string): HTMLElement {
  const dialog = document.createElement('section');
  dialog.setAttribute('role', 'dialog');
  dialog.dataset.dialogVersion = label;
  dialog.innerHTML = `
    <div aria-label="Roles and accounts selector">
      <button type="button" data-testid="role-account-switcher-item">Administrator</button>
    </div>
  `;
  return dialog;
}

afterEach(() => {
  document.documentElement.innerHTML = '<head></head><body></body>';
});

describe('NetSuite anchor lifecycle and placement leases', () => {
  it('lets the module own manual reconciliation without document observers or load listeners', async () => {
    loadProfileFixture();
    const context = resolveNetSuitePageContext(document, { hostUrl: HOME_URL });
    const observer = vi.spyOn(window.MutationObserver.prototype, 'observe');
    const listen = vi.spyOn(document, 'addEventListener');
    const registry = createDefaultNetSuiteAnchorRegistry();
    const controller = new AbortController();
    const lease = createNetSuitePlacementLease({ anchorId: 'profile.dialog', registry, context,
      observation: 'manual', signal: controller.signal, ownerId: 'manual-pilot', createElement: (doc) => doc.createElement('span') });
    try {
      expect(lease.status).toBe('pending');
      expect(observer).not.toHaveBeenCalled();
      expect(listen.mock.calls.filter(([type]) => type === 'load')).toHaveLength(0);
      const dialog = createProfileDialog('manual'); document.body.append(dialog);
      document.dispatchEvent(new Event('load'));
      await new Promise((done) => setTimeout(done, 20));
      expect(dialog.querySelector('[data-nsp-placement-owner]')).toBeNull();
      lease.reconcile();
      expect(dialog.querySelector('[data-nsp-placement-owner="manual-pilot"]')).toBe(lease.element);
      controller.abort();
      expect(lease.status).toBe('disposed');
      expect(dialog.querySelector('[data-nsp-placement-slot]')).toBeNull();
      lease.reconcile();
      expect(dialog.querySelector('[data-nsp-placement-owner]')).toBeNull();
    } finally { lease.dispose(); observer.mockRestore(); listen.mockRestore(); }
  });

  it('waits for an asynchronously rendered role/profile SPA dialog', async () => {
    loadProfileFixture();
    const registry = createDefaultNetSuiteAnchorRegistry();
    const getContext = () => resolveNetSuitePageContext(document, { hostUrl: HOME_URL });

    expect(registry.resolve('profile.trigger', getContext()).status).toBe('available');
    expect(registry.resolve('profile.dialog', getContext()).status).toBe('pending');

    const waiting = registry.waitFor('profile.dialog', getContext, { timeoutMs: 250 });
    document.body.append(createProfileDialog('first'));

    await expect(waiting).resolves.toMatchObject({
      status: 'available',
      target: 'host',
      variant: 'next-profile-dialog',
    });
  });

  it('coexists deterministically, follows anchor replacement, and cleans up leases', async () => {
    loadProfileFixture();
    const registry = createDefaultNetSuiteAnchorRegistry();
    const getContext = () => resolveNetSuitePageContext(document, { hostUrl: HOME_URL });
    const availability: string[] = [];
    const laterLease = createNetSuitePlacementLease({
      anchorId: 'profile.dialog',
      context: getContext,
      createElement: (ownerDocument) => {
        const element = ownerDocument.createElement('span');
        element.textContent = 'Later';
        return element;
      },
      ownerId: 'later-feature',
      placement: 'append',
      priority: 20,
      registry,
      onAvailability: (state) => availability.push(state),
    });
    const earlierLease = createNetSuitePlacementLease({
      anchorId: 'profile.dialog',
      context: getContext,
      createElement: (ownerDocument) => {
        const element = ownerDocument.createElement('span');
        element.textContent = 'Earlier';
        return element;
      },
      ownerId: 'earlier-feature',
      placement: 'append',
      priority: 10,
      registry,
    });

    expect(laterLease.status).toBe('pending');
    expect(earlierLease.status).toBe('pending');
    expect(availability).toEqual(['pending']);
    const firstDialog = createProfileDialog('first');
    document.body.append(firstDialog);
    await vi.waitFor(() => {
      expect(laterLease.status).toBe('placed');
      expect(earlierLease.status).toBe('placed');
    });
    expect(availability).toEqual(['pending', 'available']);
    expect(Array.from(firstDialog.querySelectorAll('[data-nsp-placement-owner]')).map((element) => element.textContent)).toEqual([
      'Earlier',
      'Later',
    ]);

    const replacementDialog = createProfileDialog('replacement');
    firstDialog.replaceWith(replacementDialog);
    await vi.waitFor(() => {
      expect(replacementDialog.querySelector('[data-nsp-placement-owner="earlier-feature"]')).toBeTruthy();
      expect(replacementDialog.querySelector('[data-nsp-placement-owner="later-feature"]')).toBeTruthy();
    });
    expect(firstDialog.querySelector('[data-nsp-placement-owner]')).toBeNull();

    earlierLease.dispose();
    expect(replacementDialog.querySelector('[data-nsp-placement-owner="earlier-feature"]')).toBeNull();
    expect(replacementDialog.querySelector('[data-nsp-placement-owner="later-feature"]')).toBeTruthy();
    laterLease.dispose();
    expect(replacementDialog.querySelector('[data-nsp-placement-slot]')).toBeNull();
  });

  it('returns a timed-out result rather than an empty success', async () => {
    loadProfileFixture();
    const registry = createDefaultNetSuiteAnchorRegistry();
    const context = resolveNetSuitePageContext(document, { hostUrl: HOME_URL });

    await expect(registry.waitFor('profile.dialog', context, { timeoutMs: 1 })).resolves.toMatchObject({
      status: 'timed-out',
    });
  });

  it('refuses ambiguous anchors, then reattaches when attributes disambiguate them', async () => {
    loadProfileFixture();
    const registry = createDefaultNetSuiteAnchorRegistry();
    const getContext = () => resolveNetSuitePageContext(document, { hostUrl: HOME_URL });
    const trigger = document.querySelector('[data-testid="omni-box-role-avatar-button"]')!;
    const duplicate = trigger.cloneNode(true) as HTMLElement;
    document.body.append(duplicate);
    expect(registry.resolve('profile.trigger', getContext()).status).toBe('ambiguous');
    const lease = createNetSuitePlacementLease({ anchorId: 'profile.trigger', registry, context: getContext,
      ownerId: 'ambiguity-pilot', createElement: (doc) => doc.createElement('span') });
    expect(lease.status).toBe('ambiguous');
    expect(document.querySelector('[data-nsp-placement-owner]')).toBeNull();
    duplicate.removeAttribute('data-testid');
    duplicate.removeAttribute('telemetryid');
    await vi.waitFor(() => expect(lease.status).toBe('placed'));
    expect(lease.element?.closest('button')).toBe(trigger);
    lease.dispose();
    expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
  });
});
