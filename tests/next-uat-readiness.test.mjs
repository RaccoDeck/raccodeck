import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CANONICAL_CHROME_BUILD,
  NextUatReadinessError,
  buildChromeLaunchCommand,
  verifyNextUatReadiness,
} from '../tools/next-uat-readiness.mjs';

const temporaryRoots = [];

function writeText(path, contents = 'fixture') {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents, 'utf8');
}

function createFixture() {
  const root = mkdtempSync(join(tmpdir(), 'nsp-next-uat-'));
  temporaryRoots.push(root);
  const source = join(root, 'src', 'feature.ts');
  const build = join(root, CANONICAL_CHROME_BUILD);
  writeText(source, 'export {};');
  writeText(join(build, 'manifest.json'), JSON.stringify({
    content_scripts: [{
      all_frames: true,
      js: ['content-scripts/content.js'],
      matches: ['https://*.netsuite.com/*'],
    }],
    manifest_version: 3,
  }));
  writeText(join(build, 'background.js'));
  writeText(join(build, 'content-scripts', 'content.js'));
  const old = new Date('2026-08-19T12:00:00.000Z');
  const current = new Date('2026-08-19T12:01:00.000Z');
  utimesSync(source, old, old);
  for (const path of [
    join(build, 'manifest.json'),
    join(build, 'background.js'),
    join(build, 'content-scripts', 'content.js'),
  ]) utimesSync(path, current, current);
  return { build, root, source };
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { force: true, recursive: true });
});

describe('NetSuite Next UAT readiness', () => {
  it('accepts a current production MV3 artifact and prints only the canonical path', () => {
    const fixture = createFixture();
    const report = verifyNextUatReadiness(fixture.root, {
      chromePath: 'C:\\Chrome\\chrome.exe',
      profilePath: 'C:\\Temp\\next-profile',
      url: 'https://12345.app.netsuite.com/next/sales-order/1',
    });

    expect(report.buildRoot).toBe(fixture.build);
    expect(report.launchCommand).not.toContain('--remote-debugging');
    expect(report.launchCommand).not.toContain('--remote-allow-origins');
    expect(report.launchCommand.replaceAll('\\', '/')).toContain('.output/chrome-mv3');
    expect(report.launchCommand).not.toContain('chrome-production');
  });

  it('omits the launch command when only a named Chrome profile is supplied', () => {
    const command = buildChromeLaunchCommand({
      chromePath: 'C:\\Chrome\\chrome.exe',
      extensionPath: 'C:\\extension',
      profileDirectory: 'Profile 3',
      url: 'https://12345.app.netsuite.com/next/sales-order/1',
    });

    expect(command).toBeUndefined();
  });

  it('supports an explicit user-data root and profile directory together', () => {
    const command = buildChromeLaunchCommand({
      extensionPath: 'C:\\extension',
      profileDirectory: 'Profile 3',
      userDataDir: 'C:\\Chrome UAT',
      url: 'https://12345.app.netsuite.com/next/sales-order/1',
    });

    expect(command).toContain("--user-data-dir='C:\\Chrome UAT'");
    expect(command).toContain("--profile-directory='Profile 3'");
  });

  it('keeps artifact preflight usable without a Chrome data directory', () => {
    const fixture = createFixture();
    const report = verifyNextUatReadiness(fixture.root, {
      extensionPath: 'C:\\extension',
      url: 'https://12345.app.netsuite.com/next/sales-order/1',
    });

    expect(report.buildRoot).toBe(fixture.build);
    expect(report.launchCommand).toBeUndefined();
  });

  it('omits the launch command for the standard Chrome user-data directory and its profiles', () => {
    const home = homedir();
    const standardDir = process.platform === 'win32'
      ? join(process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'Google', 'Chrome', 'User Data')
      : process.platform === 'darwin'
        ? join(home, 'Library', 'Application Support', 'Google', 'Chrome')
        : join(process.env.CHROME_CONFIG_HOME ?? process.env.XDG_CONFIG_HOME ?? join(home, '.config'), 'google-chrome');

    for (const userDataDir of [standardDir, join(standardDir, 'Profile 3')]) {
      expect(buildChromeLaunchCommand({
        extensionPath: 'C:\\extension',
        userDataDir,
        url: 'https://12345.app.netsuite.com/next/sales-order/1',
      })).toBeUndefined();
    }
  });

  it('rejects an artifact older than the newest source input', () => {
    const fixture = createFixture();
    const newer = new Date('2026-08-19T12:02:00.000Z');
    utimesSync(fixture.source, newer, newer);

    expect(() => verifyNextUatReadiness(fixture.root)).toThrowError(NextUatReadinessError);
    expect(() => verifyNextUatReadiness(fixture.root)).toThrow(/artifact is stale/i);
  });

  it('rejects missing or non-MV3 production artifacts', () => {
    const fixture = createFixture();
    writeText(join(fixture.build, 'manifest.json'), JSON.stringify({ manifest_version: 2 }));

    expect(() => verifyNextUatReadiness(fixture.root)).toThrow(/Manifest V3/);
    rmSync(join(fixture.build, 'content-scripts', 'content.js'));
    expect(() => verifyNextUatReadiness(fixture.root)).toThrow(/Missing required Chrome artifact/);
  });

  it('omits a launch command until a live target URL is supplied', () => {
    expect(buildChromeLaunchCommand({ extensionPath: 'C:\\extension' })).toBeUndefined();
  });
});
