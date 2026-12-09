import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const PRODUCT_NAME = 'RaccoDeck';
const PRODUCT_SHORT_NAME = 'RaccoDeck';

interface PackageJson {
  description: string;
  name: string;
  version: string;
}

interface PackageLockJson {
  name: string;
  packages?: Record<string, { name?: string; version?: string }>;
  version: string;
}

interface ChromeLocaleMessages {
  appDescription: { message: string };
  appName: { message: string };
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function expectExistingAsset(path: string): Buffer {
  expect(existsSync(path), path).toBe(true);
  expect(statSync(path).size, path).toBeGreaterThan(0);
  return readFileSync(path);
}

describe('extension build metadata', () => {
  it('keeps package metadata aligned with the display product name', () => {
    const packageJson = readJson<PackageJson>('package.json');
    const packageLockJson = readJson<PackageLockJson>('package-lock.json');

    expect(packageJson.name).toBe('raccodeck');
    expect(packageJson.description).toContain(PRODUCT_NAME);
    expect(packageLockJson.name).toBe(packageJson.name);
    expect(packageLockJson.version).toBe(packageJson.version);
    expect(packageLockJson.packages?.['']?.name).toBe(packageJson.name);
    expect(packageLockJson.packages?.['']?.version).toBe(packageJson.version);
  });

  it('uses the localized product name across the WXT manifest and HTML entrypoints', () => {
    const enMessages = readJson<ChromeLocaleMessages>('public/_locales/en/messages.json');
    const frMessages = readJson<ChromeLocaleMessages>('public/_locales/fr/messages.json');
    const wxtConfig = readFileSync('wxt.config.ts', 'utf8');
    const popupHtml = readFileSync('entrypoints/popup/index.html', 'utf8');
    const optionsHtml = readFileSync('entrypoints/options/index.html', 'utf8');

    expect(enMessages.appName.message).toBe(PRODUCT_NAME);
    expect(frMessages.appName.message).toBe(PRODUCT_NAME);
    expect(enMessages.appDescription.message).toContain('NetSuite');
    expect(frMessages.appDescription.message).toContain('NetSuite');
    expect(wxtConfig).toContain("name: '__MSG_appName__'");
    expect(wxtConfig).toContain(`short_name: '${PRODUCT_SHORT_NAME}'`);
    expect(wxtConfig).toContain("description: '__MSG_appDescription__'");
    expect(wxtConfig).toContain("default_title: '__MSG_appName__'");
    expect(wxtConfig).toContain("default_locale: 'en'");
    expect(wxtConfig).toContain('resolveNetSuiteBuildProfile(mode)');
    expect(wxtConfig).toContain('__NSP_NETSUITE_BUILD_PROFILE__');
    expect(wxtConfig).not.toContain('web_accessible_resources');
    expect(wxtConfig).not.toContain('text-enhance-sparkle.svg');
    expect(popupHtml).toContain(`<title>${PRODUCT_NAME}</title>`);
    expect(optionsHtml).toContain(`<title>${PRODUCT_NAME} - Options</title>`);
  });

  it('ships the browser icon assets expected by WXT manifest generation', () => {
    for (const size of [16, 32, 48, 96, 128]) {
      const bytes = expectExistingAsset(join('public', 'icon', `${size}.png`));
      expect(Array.from(bytes.subarray(0, 8)), `${size}.png`).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    }

    const svgText = expectExistingAsset(join('public', 'icons', 'raccodeck.svg')).toString('utf8');
    expect(svgText).toContain(`<title id="title">${PRODUCT_NAME} icon</title>`);
    expect(existsSync(join('public', 'assets', 'text-enhance-sparkle.svg'))).toBe(false);
  });
});
