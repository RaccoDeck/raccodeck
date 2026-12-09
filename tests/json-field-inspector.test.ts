// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeaturePanelHelpers } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  JSON_FIELD_CANDIDATE_LIMIT,
  JSON_FIELD_CAPTURE_LIMIT,
  JSON_FIELD_COPY_TIMEOUT_MS,
  JSON_FIELD_DEPTH_LIMIT,
  JSON_FIELD_TEXT_LIMIT,
  collectJsonFieldInspection,
  qualifyJsonFieldInspectorTarget,
  renderJsonFieldInspectorPanel,
  serializeJsonFieldInspection,
  writeJsonFieldClipboardText,
} from '../src/modules/json-field-inspector/module.entry';
import { jsonFieldInspectorManifest } from '../src/modules/json-field-inspector/module.manifest';

const NETSUITE_URL =
  'https://td3050000.app.netsuite.com/app/common/custom/custrecordentry.nl?id=42&e=T';

function makeHelpers(): FeaturePanelHelpers {
  return {
    close: vi.fn(),
    openFeature: vi.fn(),
    setBusy: vi.fn(),
    setStatus: vi.fn(),
  };
}

describe('JSON Field Inspector 0.3', () => {
  beforeEach(() => {
    window.location.href = NETSUITE_URL;
    document.title = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (navigator as unknown as { clipboard?: Clipboard }).clipboard;
    delete (document as unknown as { execCommand?: (command: string) => boolean }).execCommand;
    document.documentElement.innerHTML = '';
  });

  it('publishes the consolidated 0.3 export contract without a native Next claim', () => {
    expect(jsonFieldInspectorManifest.version).toBe('0.3.0');
    expect(jsonFieldInspectorManifest.riskLevel).toBe('export');
    expect(jsonFieldInspectorManifest.cleanupRequired).toBe(true);
    expect(jsonFieldInspectorManifest.uiSupport).toEqual({
      classic: 'supported', redwood: 'supported', next: 'limited',
    });
    expect(jsonFieldInspectorManifest.requiredUiCapabilities)
      .toEqual(['content-document', 'route-lifecycle']);
  });

  it('inspects and refreshes embedded Classic JSON while rendering in the Next host', async () => {
    vi.useFakeTimers();
    document.body.dataset.pageTheme = 'next';
    const frame = document.createElement('iframe');
    frame.id = 'classicIframe';
    document.body.append(frame);
    const contentDocument = frame.contentDocument!;
    contentDocument.body.innerHTML = '<textarea id="payload">{"before":true}</textarea>';
    const container = document.createElement('section');
    document.body.append(container);

    renderJsonFieldInspectorPanel(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NETSUITE_URL,
    }, makeHelpers());

    expect(container.textContent).toContain('"before": true');
    expect(contentDocument.querySelector('[data-nsp-json-field-inspector]')).toBeNull();
    contentDocument.querySelector<HTMLTextAreaElement>('#payload')!.value = '{"after":true}';
    const refresh = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Refresh visible JSON')!;
    refresh.click();
    await vi.runAllTimersAsync();
    expect(container.textContent).toContain('"after": true');
    expect(container.querySelector('pre')?.ownerDocument).toBe(document);
  });

  it('fails closed for external, stale, login, Notice, permission, and expired targets', () => {
    expect(
      qualifyJsonFieldInspectorTarget(
        'https://example.com/app/common/custom/custrecordentry.nl?id=42',
        document,
        NETSUITE_URL,
      ).allowed,
    ).toBe(false);
    expect(
      qualifyJsonFieldInspectorTarget(
        NETSUITE_URL,
        document,
        `${NETSUITE_URL}&changed=T`,
      ).reason,
    ).toContain('target changed');

    for (const blocked of [
      { title: 'NetSuite Login', html: '' },
      { title: 'Notice', html: '' },
      { title: '', html: '<p>Permission Violation</p>' },
      { title: '', html: '<p>Unexpected Error</p>' },
      { title: '', html: '<p>Your session has timed out.</p>' },
    ]) {
      document.title = blocked.title;
      document.body.innerHTML = blocked.html;
      expect(
        qualifyJsonFieldInspectorTarget(NETSUITE_URL, document, NETSUITE_URL).allowed,
      ).toBe(false);
    }
  });

  it('captures only visible object/array JSON and excludes owned, sensitive, and scalar candidates', () => {
    document.body.innerHTML = `
      <div data-nsps-label="Payload"><textarea id="custrecord_payload">{"ok":true}</textarea></div>
      <textarea id="array_payload">[1,2]</textarea>
      <textarea id="scalar">44</textarea>
      <textarea id="secret_token">{"value":"do-not-capture"}</textarea>
      <div hidden><textarea id="hidden_payload">{"hidden":true}</textarea></div>
      <div data-nsp-workbench><textarea id="owned_payload">{"owned":true}</textarea></div>
      <pre id="nested"><code>{"once":true}</code></pre>
    `;

    const snapshot = collectJsonFieldInspection(document, NETSUITE_URL, NETSUITE_URL);

    expect(snapshot.candidates.map((candidate) => candidate.fieldId)).toEqual([
      'array_payload',
      'custrecord_payload',
      'nested',
    ]);
    expect(snapshot.report.captured).toBe(3);
    expect(snapshot.report.sensitiveCandidateExcluded).toBe(1);
    // RaccoDeck-owned DOM is outside the native candidate budget and counters.
    expect(snapshot.report.candidateElementsTotal).toBe(7);
    expect(snapshot.report.hiddenOrOwnedExcluded).toBe(2);
    expect(snapshot.candidates.some((candidate) => candidate.prettyJson.includes('do-not-capture'))).toBe(false);
  });

  it('redacts sensitive keys, sanitizes embedded URLs, and serializes no raw secret', () => {
    const rawSecret = 'private-token-value';
    document.body.innerHTML = `
      <textarea id="payload">{
        "password":"${rawSecret}",
        "nested":{"apiToken":"${rawSecret}"},
        "url":"https://td3050000.app.netsuite.com/app/common/custom/custrecordentry.nl?id=42&token=${rawSecret}&h=signed#fragment"
      }</textarea>
    `;
    const snapshot = collectJsonFieldInspection(document, NETSUITE_URL, NETSUITE_URL);
    const serialized = serializeJsonFieldInspection(snapshot);

    expect(snapshot.report.redactedValues).toBe(2);
    expect(serialized).not.toContain(rawSecret);
    expect(serialized).toContain('[redacted]');
    expect(serialized).not.toContain('token=');
    expect(serialized).not.toContain('h=');
    expect(serialized).not.toContain('#fragment');
    expect(JSON.parse(serialized)).toMatchObject({
      capture: { captured: 1, supportedPage: true },
      fields: [{ fieldId: 'payload', redactedValues: 2 }],
    });
  });

  it('enforces candidate, capture, size, and complexity limits with completeness metadata', () => {
    const candidates = Array.from(
      { length: JSON_FIELD_CANDIDATE_LIMIT + 1 },
      (_, index) => `<textarea id="payload_${index}">{"index":${index}}</textarea>`,
    ).join('');
    document.body.innerHTML = candidates;
    const bounded = collectJsonFieldInspection(document, NETSUITE_URL, NETSUITE_URL);
    expect(bounded.report.candidateElementsExamined).toBe(JSON_FIELD_CANDIDATE_LIMIT);
    expect(bounded.report.candidateElementsTotal).toBe(JSON_FIELD_CANDIDATE_LIMIT + 1);
    expect(bounded.candidates).toHaveLength(JSON_FIELD_CAPTURE_LIMIT);
    expect(bounded.report.truncated).toBe(true);

    let nested: Record<string, unknown> = { leaf: true };
    for (let depth = 0; depth <= JSON_FIELD_DEPTH_LIMIT; depth += 1) {
      nested = { child: nested };
    }
    document.body.innerHTML = `
      <textarea id="oversized"></textarea>
      <textarea id="complex"></textarea>
    `;
    document.querySelector<HTMLTextAreaElement>('#oversized')!.value =
      `{"value":"${'x'.repeat(JSON_FIELD_TEXT_LIMIT)}"}`;
    document.querySelector<HTMLTextAreaElement>('#complex')!.value = JSON.stringify(nested);
    const rejected = collectJsonFieldInspection(document, NETSUITE_URL, NETSUITE_URL);
    expect(rejected.candidates).toHaveLength(0);
    expect(rejected.report.oversizedOrComplexExcluded).toBe(2);
  });

  it('acknowledges refresh immediately and suppresses duplicate refreshes', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<textarea id="payload">{"before":true}</textarea>';
    const container = document.createElement('div');
    document.body.append(container);
    const helpers = makeHelpers();
    renderJsonFieldInspectorPanel(container, { url: NETSUITE_URL }, helpers);
    const source = document.querySelector<HTMLTextAreaElement>('#payload')!;
    source.value = '{"after":true}';
    const refresh = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Refresh visible JSON',
    ) as HTMLButtonElement;

    refresh.click();
    refresh.click();
    expect(refresh.textContent).toBe('Refreshing...');
    expect(refresh.disabled).toBe(true);
    expect(refresh.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Refreshing');
    expect((helpers.setBusy as ReturnType<typeof vi.fn>).mock.calls.filter(
      ([busy]) => busy === true,
    )).toHaveLength(1);

    await vi.runAllTimersAsync();
    expect(refresh.textContent).toBe('Refresh visible JSON');
    expect(refresh.disabled).toBe(false);
    expect(container.textContent).toContain('"after": true');
  });

  it('provides immediate duplicate-safe report copy without exposing raw sensitive values', async () => {
    let releaseClipboard!: () => void;
    const writeText = vi.fn((_text: string) => new Promise<void>((resolve) => {
      releaseClipboard = resolve;
    }));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    document.body.innerHTML = '<textarea id="payload">{"password":"secret","ok":true}</textarea>';
    const container = document.createElement('div');
    document.body.append(container);
    renderJsonFieldInspectorPanel(container, { url: NETSUITE_URL }, makeHelpers());
    const copy = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Copy inspection JSON',
    ) as HTMLButtonElement;

    copy.click();
    copy.click();
    expect(copy.textContent).toBe('Copying...');
    expect(copy.disabled).toBe(true);
    expect(copy.getAttribute('aria-busy')).toBe('true');
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).not.toContain('"secret"');
    expect(writeText.mock.calls[0][0]).toContain('[redacted]');

    releaseClipboard();
    await vi.waitFor(() => expect(copy.textContent).toBe('Copy inspection JSON'));
  });

  it('rejects stale source and navigation before copying', () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    document.body.innerHTML = '<textarea id="payload">{"ok":true}</textarea>';
    const container = document.createElement('div');
    document.body.append(container);
    renderJsonFieldInspectorPanel(container, { url: NETSUITE_URL }, makeHelpers());
    const source = document.querySelector<HTMLTextAreaElement>('#payload')!;
    const copyPretty = container.querySelector<HTMLButtonElement>('[data-json-field-copy]')!;

    source.value = '{"changed":true}';
    copyPretty.click();
    expect(writeText).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')?.textContent).toContain('changed');

    const secondContainer = document.createElement('div');
    document.body.append(secondContainer);
    source.value = '{"ok":true}';
    renderJsonFieldInspectorPanel(secondContainer, { url: NETSUITE_URL }, makeHelpers());
    window.location.href = `${NETSUITE_URL}&changed=T`;
    secondContainer.querySelector<HTMLButtonElement>('[data-json-field-copy]')!.click();
    expect(writeText).not.toHaveBeenCalled();
    expect(secondContainer.querySelector('[role="status"]')?.textContent).toContain('target changed');
  });

  it('rejects a clipboard timeout without a selection fallback or native focus change', async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn((_text: string) => new Promise<void>(() => undefined)) },
    });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand,
    });

    const nativeInput = document.createElement('input');
    document.body.append(nativeInput); nativeInput.focus();
    const pending = expect(writeJsonFieldClipboardText('{"ok":true}', document)).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(JSON_FIELD_COPY_TIMEOUT_MS);
    await pending;
    expect(execCommand).not.toHaveBeenCalled();
    expect(document.querySelector('textarea[readonly]')).toBeNull();
    expect(document.activeElement).toBe(nativeInput);
  });

  it('removes owned UI and prevents late refresh after lifecycle disposal', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<textarea id="payload">{"ok":true}</textarea>';
    const container = document.createElement('div');
    document.body.append(container);
    const scope = new LifecycleScope();
    renderJsonFieldInspectorPanel(container, { scope, url: NETSUITE_URL }, makeHelpers());
    const refresh = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Refresh visible JSON',
    ) as HTMLButtonElement;
    refresh.click();
    expect(refresh.textContent).toBe('Refreshing...');

    await scope.dispose();
    await vi.runAllTimersAsync();
    expect(container.querySelector('[data-nsp-json-field-inspector]')).toBeNull();
  });
});
