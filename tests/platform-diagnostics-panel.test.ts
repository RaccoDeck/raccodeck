// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { buildSafePlatformDiagnostics, renderPlatformDiagnostics } from '../src/modules/page-diagnostics/platform-panel';
import { clearFeatureRuntimeState, reportFeatureState } from '../src/platform/runtime/feature-state';
import { LifecycleScope } from '../src/core/lifecycle-scope';

afterEach(() => { document.body.innerHTML = ''; clearFeatureRuntimeState(); });
describe('safe platform diagnostics', () => {
  it('never exports host URLs, custom attributes, account IDs or record values', () => {
    document.body.innerHTML = '<h1 class="uir-record-type private-account-marker">Private customer title</h1><input value="private-record-value">';
    reportFeatureState('test-feature', true, 'not-applicable', 'anchor-unavailable');
    const result = buildSafePlatformDiagnostics({ url: 'https://private-account.netsuite.com/app/common/entity/custjob.nl?id=private-record-id&token=private-token' }, document);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('private-');
    expect(serialized).not.toContain('Private customer');
    expect(serialized).not.toContain('netsuite.com');
    expect(result.runtime.features[0]).toMatchObject({ requestedEnabled: true, state: 'not-applicable' });
  });
  it('subscribes within the panel scope and leaves unrelated DOM intact', async () => {
    const scope = new LifecycleScope();
    const panel = document.createElement('section');
    document.body.append(panel);
    renderPlatformDiagnostics(panel, { url: 'https://fixture.netsuite.com/next/unknown-route', scope });
    expect(panel.querySelectorAll('button')).toHaveLength(2);
    reportFeatureState('test-feature', true, 'running');
    expect(panel.querySelector('pre')?.textContent).toContain('test-feature');
    await scope.dispose();
    reportFeatureState('new-feature', true, 'running');
    expect(panel.querySelector('pre')?.textContent).not.toContain('new-feature');
  });
  it('uses the current SPA route rather than a retained launch URL', () => {
    const previous = location.href;
    const simulator = (window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM;
    simulator.setURL('https://fixture.netsuite.com/next/app/common/search/search.nl?id=42');
    try {
      const result = buildSafePlatformDiagnostics({ url: 'https://fixture.netsuite.com/next/sales-order/55' }, document);
      expect(result.page.pageType).toBe('saved-search');
      expect(JSON.stringify(result)).not.toContain('id=42');
    } finally { simulator.setURL(previous); }
  });
});
