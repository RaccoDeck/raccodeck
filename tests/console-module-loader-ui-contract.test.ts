// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import {
  ClassicUiAdapter,
  NextUiAdapter,
  RedwoodUiAdapter,
} from '../src/core/netsuite/ui-adapter';
import { evaluateNetSuiteUiCompatibility } from '../src/core/netsuite/ui-support';
import consoleModuleLoader from '../src/modules/console-module-loader/module.entry';
import { consoleModuleLoaderManifest } from '../src/modules/console-module-loader/module.manifest';
import loadNModule from '../src/modules/load-n-module/module.entry';
import { loadNModuleManifest } from '../src/modules/load-n-module/module.manifest';
import recordToConsole from '../src/modules/record-to-console/module.entry';
import { recordToConsoleManifest } from '../src/modules/record-to-console/module.manifest';

describe('Console Module Loader UI contract', () => {
  it('retires legacy implementations behind the audited canonical owner', () => {
    expect(loadNModule).toBe(consoleModuleLoader);
    expect(recordToConsole).toBe(consoleModuleLoader);
    for (const manifest of [loadNModuleManifest, recordToConsoleManifest]) {
      expect(manifest.riskLevel).toBe('debug');
      expect(manifest.netSuiteApis).toEqual([]);
      expect(manifest.uiSupport).toEqual({
        classic: 'not-applicable',
        redwood: 'not-applicable',
        next: 'not-applicable',
      });
      expect(evaluateNetSuiteUiCompatibility(manifest, new ClassicUiAdapter(document))).toMatchObject({
        allowed: false,
        status: 'not-applicable',
      });
    }
  });

  it('supports host MAIN-world exposure only where the bridge is proven', () => {
    expect(consoleModuleLoaderManifest.requiredUiCapabilities).toEqual(['host-document']);
    expect(consoleModuleLoaderManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'blocked',
    });
    expect(evaluateNetSuiteUiCompatibility(consoleModuleLoaderManifest, new ClassicUiAdapter(document))).toMatchObject({
      allowed: true,
      status: 'supported',
    });
    expect(evaluateNetSuiteUiCompatibility(consoleModuleLoaderManifest, new RedwoodUiAdapter(document))).toMatchObject({
      allowed: true,
      status: 'supported',
    });
    expect(evaluateNetSuiteUiCompatibility(consoleModuleLoaderManifest, new NextUiAdapter(document))).toMatchObject({
      allowed: false,
      status: 'blocked',
    });
  });
});
