// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  entry,
  restoreBundleLockNotices,
  silenceBundleLockNotices,
} from '../src/archive/bundle-lock-notice-silencer/module.entry';
import { bundleLockNoticeSilencerManifest } from '../src/archive/bundle-lock-notice-silencer/module.manifest';

const PAGE_FIXTURES = ['recent-modules-classic.html', 'recent-modules-redwood.html'].map(
  (name) => [name, readFileSync(join('tests', 'fixtures', name), 'utf8')] as const,
);

describe('bundle-lock-notice-silencer module', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    restoreBundleLockNotices(document);
  });

  it('silences bundle lock hover tooltips and strips intrusive titles', () => {
    expect(bundleLockNoticeSilencerManifest.defaultEnabled).toBe(false);
    const icon = document.createElement('span');
    icon.className = 'uir-bundle-locked-icon';
    icon.title = 'The bundle author has locked this object.';
    document.body.appendChild(icon);

    silenceBundleLockNotices(document);

    expect(document.getElementById('nsp-bundle-lock-silencer-style')).toBeNull();
    expect(icon.hasAttribute('title')).toBe(false);
    expect(icon.getAttribute('data-nsp-bundle-lock-original-title')).toContain('bundle author has locked');
    expect(icon.style.pointerEvents).toBe('');
  });

  it('restores original tooltips on unmount', () => {
    const icon = document.createElement('span');
    icon.className = 'uir-bundle-locked-icon';
    icon.title = 'The bundle author has locked this object.';
    document.body.appendChild(icon);

    const context = { url: 'https://123.app.netsuite.com/app/common/custom/custrecord.nl' };
    entry.onEnable?.(context);
    expect(icon.hasAttribute('title')).toBe(false);

    entry.onDisable?.(context);
    expect(icon.getAttribute('title')).toContain('bundle author has locked');
    expect(icon.hasAttribute('data-nsp-bundle-lock-original-title')).toBe(false);
  });

  it.each(PAGE_FIXTURES)('silences and restores bundle notices in %s', (_name, html) => {
    document.body.innerHTML = html;
    expect(silenceBundleLockNotices(document)).toBe(true);
    expect(document.querySelector('[data-nsp-bundle-lock-original-title]')).not.toBeNull();
    expect(restoreBundleLockNotices(document)).toBe(true);
    expect(document.querySelector('[data-nsp-bundle-lock-original-title]')).toBeNull();
  });
});
