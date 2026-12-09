import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();

function readRepoFile(path: string): string {
  return readFileSync(join(root, path), 'utf8');
}

describe('publication prep documentation', () => {
  it('describes the narrow packaged ESM resource without a blanket resource rejection claim', () => {
    const security = readRepoFile('SECURITY.md');
    expect(security).toContain('content-scripts/esm/*');
    expect(security).toContain('Chrome Manifest V3');
    expect(security).toContain('Firefox Manifest V2');
    expect(security).not.toContain('no build publishes a web-accessible resource');
    expect(security).not.toMatch(/It rejects\s+web-accessible resources/);
  });

  it('documents documentary levels independently of executed qualification', () => {
    const guide = readRepoFile('docs/CONTRIBUTING_DOCS_AND_UAT.md');
    expect(guide).toContain('ne prouve aucune exécution');
    expect(guide).toContain('source, build, navigateur et profil');
    expect(guide).not.toContain('Gold (Recetté)');
    expect(guide).not.toContain('Platinum (Certifié NetSuite)');
    expect(guide).not.toContain('Validé sous Redwood 2026.2');
    expect(guide).toContain('--check');
  });

  it('documents extension-local privacy storage keys', () => {
    const privacy = readRepoFile('PRIVACY.md');

    for (const key of [
      'featureToggles',
      'featureSettings',
      'powerToysHighRiskMode',
      'writePowerModeEnabled',
      'writePowerModeIndicatorVisible',
      'writeAuditLog',
      'highRiskAuditLog',
      'recentNetSuitePages',
      'suiteQlScratchpadHistory',
      'recordValueTemplates',
    ]) {
      expect(privacy).toContain(key);
    }

    expect(privacy).toContain('zero telemetry');
    expect(privacy).toContain('90 days');
  });

  it('keeps README linked to publication, privacy, and build docs', () => {
    const readme = readRepoFile('README.md');

    for (const expected of [
      'PRIVACY.md',
      'CHANGELOG.md',
      'SECURITY.md',
      'docs/BROWSER_SUPPORT.md',
      'npm.cmd run build:chrome',
      'docs/RELEASE.md',
      'docs/SHARING_POLICY.md',
    ]) {
      expect(readme).toContain(expected);
    }
  });

  it('includes release, changelog, git attributes, and supply-chain workflow files', () => {
    for (const path of [
      'CHANGELOG.md',
      'docs/RELEASE.md',
      'docs/BROWSER_SUPPORT.md',
      '.gitattributes',
      '.github/workflows/supply-chain.yml',
    ]) {
      expect(existsSync(join(root, path))).toBe(true);
    }

    expect(readRepoFile('.github/workflows/ci.yml')).toContain('ubuntu-latest');
    expect(readRepoFile('.github/workflows/qualification.yml')).toContain('windows-latest');
    expect(readRepoFile('.github/workflows/qualification.yml')).toMatch(
      /package:\s*\n\s*name: package and real-browser validation\s*\n\s*needs: \[verify, coverage, audit\]/,
    );
    expect(readRepoFile('.github/workflows/supply-chain.yml')).toContain('osv-scanner');
    expect(readRepoFile('.github/workflows/supply-chain.yml')).toContain('npm sbom');
  });

  it('keeps expensive checks off push and pull request events', () => {
    // A fresh Dependabot version-update configuration can immediately open PRs
    // and fan out CI, even when no workflow subscribes directly to push.
    expect(existsSync(join(root, '.github/dependabot.yml'))).toBe(false);
    expect(existsSync(join(root, '.github/dependabot.yaml'))).toBe(false);
    const ci = readRepoFile('.github/workflows/ci.yml');
    const qualification = readRepoFile('.github/workflows/qualification.yml');
    const supply = readRepoFile('.github/workflows/supply-chain.yml');
    const events = (workflow: string) => workflow.match(/^on:\r?\n([\s\S]*?)(?=^\S)/m)?.[1];
    expect(events(ci)).toMatch(/^  pull_request:/m);
    expect(events(ci)).not.toMatch(/^  (push|schedule):/m);
    for (const workflow of [qualification, supply]) {
      expect(events(workflow)).toMatch(/^  workflow_dispatch:/m);
      expect(events(workflow)).not.toMatch(/^  (push|pull_request|schedule):/m);
      expect(workflow).toContain('cancel-in-progress: true');
    }
    expect(ci).not.toMatch(/test:coverage|build:matrix|package:check|browser-smoke|windows-latest/);
    expect(qualification).toContain('uses: ./.github/workflows/supply-chain.yml');
    expect(events(supply)).toMatch(/^  workflow_call:/m);
    expect(supply).toContain('github.workflow }}-supply-chain-');
  });
});
