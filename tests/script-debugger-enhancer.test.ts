// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scriptDebuggerEnhancerManifest } from '../src/modules/script-debugger-enhancer/module.manifest';
import scriptDebuggerEnhancerEntry, {
  applyScriptDebuggerEnhancements,
  findExecutionLogElements,
  getCurrentRuntimeVersion,
  isScriptDebuggerPage,
  selectRuntimeVersion,
  setExecutionLogVisibility,
  ensureNoticeBanner,
} from '../src/modules/script-debugger-enhancer/module.entry';
import { LifecycleScope } from '../src/platform/contracts';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

describe('script-debugger-enhancer', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('declares expected manifest configuration', () => {
    expect(scriptDebuggerEnhancerManifest).toMatchObject({
      id: 'script-debugger-enhancer',
      version: '0.1.0',
      categoryKey: 'categoryDeveloper',
      pack: 'admin-developer',
      groupKey: 'developer-tools',
      surface: 'inline',
      type: 'auto',
      runtime: 'content',
      defaultEnabled: false,
      riskLevel: 'read',
      iconKey: 'wrench',
    });
    expect(scriptDebuggerEnhancerManifest.matchPatterns).toContain('https://*.netsuite.com/app/common/scripting/scriptdebugger.nl*');
    expect(scriptDebuggerEnhancerManifest.experimental).toBe(false);
  });

  it('detects script debugger page URLs accurately', () => {
    expect(isScriptDebuggerPage('https://123456.app.netsuite.com/app/common/scripting/scriptdebugger.nl')).toBe(true);
    expect(isScriptDebuggerPage('https://123456.app.netsuite.com/app/common/scripting/scriptdebugger.nl?id=123')).toBe(true);
    expect(isScriptDebuggerPage('https://123456.app.netsuite.com/app/common/scripting/script.nl')).toBe(false);
    expect(isScriptDebuggerPage('invalid-url')).toBe(false);
  });

  it('detects and selects runtime version', () => {
    document.body.innerHTML = `
      <form name="main_form">
        <input type="radio" name="runtimeversion" value="1.0" checked />
        <input type="radio" name="runtimeversion" value="2.0" />
        <input type="radio" name="runtimeversion" value="2.1" />
      </form>
    `;

    expect(getCurrentRuntimeVersion(document)).toBe('1.0');

    const changed = selectRuntimeVersion(document, '2.1');
    expect(changed).toBe(true);
    expect(getCurrentRuntimeVersion(document)).toBe('2.1');
  });

  it('finds and toggles execution log tab visibility', () => {
    document.body.innerHTML = `
      <div class="uir-tabs">
        <a id="executionloglnk" class="uir-tab-item">Execution Log</a>
        <a id="paramslnk" class="uir-tab-item">Parameters</a>
      </div>
      <div id="executionlog_wrapper">Log content</div>
    `;

    const elements = findExecutionLogElements(document);
    expect(elements.length).toBe(2); // link and wrapper

    setExecutionLogVisibility(document, false);
    for (const el of elements) {
      expect(el.style.display).toBe('none');
      expect(el.getAttribute('data-nsp-debugger-hidden')).toBe('true');
    }

    setExecutionLogVisibility(document, true);
    for (const el of elements) {
      expect(el.style.display).not.toBe('none');
      expect(el.hasAttribute('data-nsp-debugger-hidden')).toBe(false);
    }
  });

  it('creates and removes notice banner', () => {
    document.body.innerHTML = `<div class="uir-page-title">Script Debugger</div>`;

    ensureNoticeBanner(document, true);
    const notice = document.getElementById('nsp-debugger-21-notice');
    expect(notice).toBeTruthy();
    expect(notice?.textContent).toContain('SuiteScript 2.1 selected');

    ensureNoticeBanner(document, false);
    expect(document.getElementById('nsp-debugger-21-notice')).toBeNull();
  });

  it('deduplicates targets and retains the first nonempty native display across repeated hides', () => {
    document.body.innerHTML = '<a id="executionloglnk" data-tab="executionlog" class="uir-tab-item">Execution Log</a>';
    const tab = document.querySelector<HTMLElement>('a')!;
    tab.style.setProperty('display', 'inline-flex', 'important');
    expect(findExecutionLogElements(document)).toEqual([tab]);
    setExecutionLogVisibility(document, false);
    setExecutionLogVisibility(document, false);
    tab.remove();
    setExecutionLogVisibility(document, true);
    expect(tab.style.display).toBe('inline-flex');
    expect(tab.style.getPropertyPriority('display')).toBe('important');
    expect(tab.hasAttribute('data-nsp-debugger-hidden')).toBe(false);
  });

  it('preserves external display and owned-marker changes on cleanup', () => {
    document.body.innerHTML = '<div id="executionlog_wrapper" style="display:grid">Log</div>';
    const target = document.querySelector<HTMLElement>('div')!;
    setExecutionLogVisibility(document, false);
    target.style.setProperty('display', 'flex', 'important');
    target.setAttribute('data-nsp-debugger-hidden', 'external');
    setExecutionLogVisibility(document, true);
    expect(target.style.display).toBe('flex');
    expect(target.style.getPropertyPriority('display')).toBe('important');
    expect(target.getAttribute('data-nsp-debugger-hidden')).toBe('external');
  });

  it('does not let disposal of the previous iframe runtime unhide the new runtime', async () => {
    document.body.innerHTML = '<iframe></iframe><iframe></iframe>';
    const docs = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe')).map((frame) => frame.contentDocument!);
    const scopes = [new LifecycleScope(), new LifecycleScope()];
    docs.forEach((doc, i) => {
      doc.body.className = 'uir-classic';
      doc.body.innerHTML = '<form name="main_form"><input type="radio" name="runtimeversion" value="2.1" checked></form><div id="executionlog_wrapper" style="display:grid">Log</div>';
      scriptDebuggerEnhancerEntry.onPageLoad?.({ url: 'https://123456.app.netsuite.com/app/common/scripting/scriptdebugger.nl', uiAdapter: resolveNetSuiteUiAdapter(doc), scope: scopes[i] });
    });
    expect(docs[0].getElementById('executionlog_wrapper')!.style.display).toBe('grid');
    await scopes[0].dispose();
    expect(docs[1].getElementById('executionlog_wrapper')!.style.display).toBe('none');
    await scopes[1].dispose();
    expect(docs[1].getElementById('executionlog_wrapper')!.style.display).toBe('grid');
  });

  it('applies enhancements, reacts to version changes, and tears down cleanly', () => {
    document.body.innerHTML = `
      <div class="uir-page-title">Script Debugger</div>
      <form name="main_form">
        <input type="radio" name="runtimeversion" value="1.0" checked />
        <input type="radio" name="runtimeversion" value="2.0" />
        <input type="radio" name="runtimeversion" value="2.1" />
      </form>
      <div id="executionloglnk">Execution Log</div>
    `;

    const teardown = applyScriptDebuggerEnhancements(document);

    // Should have auto-selected 2.1
    expect(getCurrentRuntimeVersion(document)).toBe('2.1');
    // Execution log should be hidden
    const logTab = document.getElementById('executionloglnk');
    expect(logTab?.style.display).toBe('none');
    // Notice banner should be present
    expect(document.getElementById('nsp-debugger-21-notice')).toBeTruthy();

    // Switch to 1.0 manually
    const r1 = document.querySelector<HTMLInputElement>('input[value="1.0"]')!;
    r1.checked = true;
    r1.dispatchEvent(new Event('change'));

    // Should restore execution log and remove banner
    expect(logTab?.style.display).not.toBe('none');
    expect(document.getElementById('nsp-debugger-21-notice')).toBeNull();

    // Clean teardown
    teardown();
    expect(logTab?.style.display).not.toBe('none');
  });

  it('mounts on script debugger page and disposes with LifecycleScope', () => {
    document.body.innerHTML = `
      <form name="main_form">
        <input type="radio" name="runtimeversion" value="1.0" checked />
        <input type="radio" name="runtimeversion" value="2.1" />
      </form>
      <div id="executionloglnk">Execution Log</div>
    `;

    const scope = new LifecycleScope();
    scriptDebuggerEnhancerEntry.onPageLoad?.({
      url: 'https://test.netsuite.com/app/common/scripting/scriptdebugger.nl',
      scope,
    });

    expect(getCurrentRuntimeVersion(document)).toBe('2.1');
    const logTab = document.getElementById('executionloglnk');
    expect(logTab?.style.display).toBe('none');

    scope.dispose();
    expect(logTab?.style.display).not.toBe('none');
  });
});
