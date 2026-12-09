// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('wxt/browser', () => ({
  browser: {
    i18n: { getMessage: vi.fn(() => '') },
    storage: { local: { get: vi.fn(async () => ({})), set: vi.fn(async () => undefined) } },
  },
}));

import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  ClassicUiAdapter,
  NextUiAdapter,
  RedwoodUiAdapter,
  resolveNetSuiteUiAdapter,
} from '../src/core/netsuite/ui-adapter';
import { evaluateNetSuiteUiCompatibility } from '../src/core/netsuite/ui-support';
import { SCRIPT_DROP_ZONE_ID } from '../src/core/write/native-script-file-drop';
import scriptFileLab from '../src/modules/script-file-lab/module.entry';
import { scriptFileLabManifest } from '../src/modules/script-file-lab/module.manifest';
import scriptUpload from '../src/modules/script-upload/module.entry';
import { scriptUploadManifest } from '../src/modules/script-upload/module.manifest';

const SCRIPT_URL = 'https://123.app.netsuite.com/app/common/scripting/script.nl?id=42';

describe('legacy script-upload compatibility entry', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
    vi.unstubAllGlobals();
  });

  it('delegates the retired alias to Script File Lab without a second implementation', () => {
    expect(scriptUpload).toBe(scriptFileLab);
    expect(scriptUploadManifest.riskLevel).toBe('destructive');
    expect(scriptUploadManifest.netSuiteApis).toEqual([]);
    expect(scriptUploadManifest.requiredUiCapabilities).toEqual([]);
    expect(scriptUploadManifest.uiSupport).toEqual({
      classic: 'not-applicable',
      redwood: 'not-applicable',
      next: 'not-applicable',
    });
    expect(evaluateNetSuiteUiCompatibility(
      scriptUploadManifest,
      new ClassicUiAdapter(document),
    )).toMatchObject({ allowed: false, status: 'not-applicable' });
  });

  it('declares one content-document implementation across UI shells', () => {
    expect(scriptFileLabManifest.requiredUiCapabilities).toEqual(['content-document']);
    expect(scriptFileLabManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(evaluateNetSuiteUiCompatibility(
      scriptFileLabManifest,
      new ClassicUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'supported' });
    expect(evaluateNetSuiteUiCompatibility(
      scriptFileLabManifest,
      new RedwoodUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'supported' });
    expect(evaluateNetSuiteUiCompatibility(
      scriptFileLabManifest,
      new NextUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'needs-uat' });
  });

  it('mounts and cleans the native drop zone in embedded content only', async () => {
    vi.stubGlobal('location', { href: SCRIPT_URL });
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <div class="uir-field-wrapper">
        <label for="scriptfile">Script File</label>
        <input id="scriptfile" name="scriptfile" type="file">
      </div>
    `;
    const scope = new LifecycleScope();
    const context = {
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: SCRIPT_URL,
    };

    await scriptFileLab.onPageLoad?.(context);

    expect(document.getElementById(SCRIPT_DROP_ZONE_ID)).toBeNull();
    expect(contentDocument.getElementById(SCRIPT_DROP_ZONE_ID)).toBeTruthy();
    await scriptFileLab.onDisable?.(context);
    expect(contentDocument.getElementById(SCRIPT_DROP_ZONE_ID)).toBeNull();
    await scope.dispose();
  });
});
