// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { featureRegistry } from '../src/core/feature-registry';
import entry, {
  isMfaChallengeUrl,
  renderMfaTrustDeviceSafetyPanel,
} from '../src/modules/mfa-trust-device/module.entry';
import { mfaTrustDeviceManifest } from '../src/modules/mfa-trust-device/module.manifest';

const CHALLENGE_URL = 'https://td3050000.app.netsuite.com/app/login/secure/loginchallenge/entry.nl?account=demo';

describe('MFA trust-device safety boundary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('preserves the historical ID as a manual read-only informational launcher', async () => {
    const registered = featureRegistry.find((feature) => feature.id === 'mfa-trust-device');

    expect(mfaTrustDeviceManifest).toMatchObject({
      id: 'mfa-trust-device',
      type: 'manual',
      defaultEnabled: false,
      riskLevel: 'read',
      cleanupRequired: false,
      netSuiteApis: ['url'],
      requiredUiCapabilities: [],
    });
    expect(registered).toMatchObject({
      id: 'mfa-trust-device',
      type: 'manual',
      surface: 'launcher',
      riskLevel: 'read',
      defaultEnabled: false,
    });

    const registeredEntry = await registered!.load();
    expect(registeredEntry.onEnable).toBeUndefined();
    expect(registeredEntry.onPageLoad).toBeUndefined();
    expect(registeredEntry.renderPanel).toBeTypeOf('function');
  });

  it('recognizes only the NetSuite MFA challenge path', () => {
    expect(isMfaChallengeUrl(CHALLENGE_URL)).toBe(true);
    expect(isMfaChallengeUrl('https://td3050000.app.netsuite.com/app/center/card.nl')).toBe(false);
    expect(isMfaChallengeUrl('https://example.test/app/login/secure/other/entry.nl')).toBe(false);
  });

  it('renders a manual-only notice without clicking, checking, observing, or submitting auth controls', async () => {
    document.body.innerHTML = '<form id="mfa"><label><input type="checkbox" name="trustDevice"></label><button type="submit">Verify</button></form>';
    const form = document.getElementById('mfa') as HTMLFormElement;
    const checkbox = form.querySelector('input') as HTMLInputElement;
    const click = vi.spyOn(checkbox, 'click');
    const submit = vi.fn();
    form.addEventListener('submit', submit);
    const container = document.createElement('div');

    renderMfaTrustDeviceSafetyPanel(container, CHALLENGE_URL);
    form.append(document.createElement('input'));
    await Promise.resolve();

    expect(container.querySelector('[data-nsp-mfa-trust-device-boundary="manual-only"]')).not.toBeNull();
    expect(container.textContent).toContain('never selects trust-device preferences');
    expect(container.textContent).toContain('directly in NetSuite');
    expect(container.querySelectorAll('button, input, form')).toHaveLength(0);
    expect(click).not.toHaveBeenCalled();
    expect(checkbox.checked).toBe(false);
    expect(submit).not.toHaveBeenCalled();
  });

  it('contains no automatic lifecycle or trust-control mutation primitive', () => {
    const source = readFileSync(join('src', 'modules', 'mfa-trust-device', 'module.entry.ts'), 'utf8');

    expect(entry.onEnable).toBeUndefined();
    expect(entry.onPageLoad).toBeUndefined();
    expect(source).not.toMatch(/\.click\s*\(/);
    expect(source).not.toContain('MutationObserver');
    expect(source).not.toMatch(/\.checked\s*=/);
    expect(source).not.toMatch(/querySelector(?:All)?<[^>]+>\([^)]*trust/i);
  });
});
