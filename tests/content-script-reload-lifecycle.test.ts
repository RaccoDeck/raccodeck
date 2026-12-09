import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const contentRuntime = readFileSync(
  join('src', 'content-runtime.ts'),
  'utf8',
);

function mainSource(): string {
  const mainStart = contentRuntime.search(/async\s+function\s+runContentRuntime\s*\(\s*ctx\s*:/);
  expect(mainStart, 'content runtime must accept the WXT ContentScriptContext').toBeGreaterThan(-1);
  return contentRuntime.slice(mainStart);
}

describe('content-script reload lifecycle contract', () => {
  it('marks the live document root so stale Next wrapper realms fail health checks', () => {
    const source = mainSource();
    const claim = source.indexOf('contentRuntimeRoot?.setAttribute(');
    const health = source.indexOf('buildContentScriptHealthResponse(');
    const probeListener = source.indexOf(
      'ctx.addEventListener(document, CONTENT_SCRIPT_RUNTIME_PROBE_EVENT',
    );
    const probeDispatch = source.indexOf(
      'document.dispatchEvent(new Event(CONTENT_SCRIPT_RUNTIME_PROBE_EVENT))',
    );

    expect(claim).toBeGreaterThan(-1);
    expect(probeListener).toBeGreaterThan(claim);
    expect(probeDispatch).toBeGreaterThan(probeListener);
    expect(health).toBeGreaterThan(claim);
    expect(health).toBeGreaterThan(probeDispatch);
    expect(source.slice(health, health + 180)).toContain(
      'isContentRuntimeActive()',
    );
  });

  it('prepares the overlay runtime and registers invalidation before bypass or asynchronous startup', () => {
    const source = mainSource();
    const prepare = source.indexOf('prepareOverlayRuntime(document)');
    const invalidation = source.indexOf('ctx.onInvalidated(');
    const bypass = source.indexOf('if (shouldBypassOnCurrentPath(');
    const firstAwait = source.search(/\bawait\b/);

    expect(prepare, 'reload recovery must prepare the shared overlay runtime').toBeGreaterThan(-1);
    expect(invalidation, 'reload recovery must subscribe to WXT invalidation').toBeGreaterThan(-1);
    expect(bypass, 'expected the NetSuite bypass guard in content main').toBeGreaterThan(-1);
    expect(firstAwait, 'expected asynchronous content startup').toBeGreaterThan(-1);
    expect(prepare).toBeLessThan(bypass);
    expect(prepare).toBeLessThan(firstAwait);
    expect(invalidation).toBeLessThan(bypass);
    expect(invalidation).toBeLessThan(firstAwait);
  });

  it('connects invalidation to overlay disposal and every entrypoint listener cleanup', () => {
    const source = mainSource();
    const invalidation = source.indexOf('ctx.onInvalidated(');
    const firstAwait = source.search(/\bawait\b/);
    const startupPrefix = source.slice(invalidation, firstAwait);
    const featureCleanup = startupPrefix.indexOf(
      'disposeActiveContentFeaturesForInvalidation()',
    );
    const dispose = startupPrefix.indexOf('disposeOverlayRuntime(document)');
    const runtimeListenerRemoval = startupPrefix.indexOf(
      'browser.runtime.onMessage.removeListener(',
    );
    const storageListenerRemoval = startupPrefix.indexOf(
      'browser.storage.onChanged.removeListener(',
    );

    expect(invalidation).toBeGreaterThan(-1);
    expect(featureCleanup).toBeGreaterThan(-1);
    expect(dispose).toBeGreaterThan(-1);
    expect(startupPrefix).toMatch(
      /browser\.runtime\.onMessage\.removeListener\s*\(/,
    );
    expect(startupPrefix).toMatch(
      /browser\.storage\.onChanged\.removeListener\s*\(/,
    );
    expect(startupPrefix).toMatch(/stopWatchingLocation(?:\?\.)?\s*\(/);
    expect(startupPrefix).not.toContain(
      'disableActiveContentFeatures(location.href',
    );
    expect(featureCleanup).toBeLessThan(dispose);
    expect(dispose).toBeLessThan(runtimeListenerRemoval);
    expect(dispose).toBeLessThan(storageListenerRemoval);
  });

  it('relays the Command Center shortcut only from an exact Next Classic iframe', () => {
    const source = mainSource();
    expect(source).toContain(
      'isNextEmbeddedClassicChildUrl(location.href, document.referrer)',
    );
    expect(source).toContain(
      'createCommandCenterShortcutRelayRequest(',
    );
    expect(source).toContain('window.parent.postMessage(');
    expect(source).toContain(
      'isCommandCenterShortcutRelayWindowTarget(',
    );
    expect(source).toMatch(
      /ctx\.addEventListener\(\s*window,\s*'keydown',\s*commandCenterKeydownListener,\s*\{ capture: true \}/,
    );
  });
});
