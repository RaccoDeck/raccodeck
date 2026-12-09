// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: mocks.get } } } }));

import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  getSavedSearchNativeAuthorizationError,
  getSavedSearchNativeRuntimeSignal,
  registerSavedSearchNativeRuntime,
  SAVED_SEARCH_NATIVE_ACTIONS_ID,
} from '../src/core/write/saved-search-native-authorization';

const PAGE_URL = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=42&e=T';
const WRITER = 'saved-search-native-actions';
const COMMAND = 'command-palette';
const EXCLUSIONS = 'role-account-feature-exclusions';
const scopes: LifecycleScope[] = [];
let state: Record<string, unknown>;
const setUrl = (url: string) => (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);

function scope(): LifecycleScope {
  const value = new LifecycleScope(); scopes.push(value); return value;
}
function grant(doc = document, url = PAGE_URL): LifecycleScope {
  const value = scope(); registerSavedSearchNativeRuntime(doc, url, value); return value;
}
function exclude(rules: unknown[]): void {
  state = {
    featureToggles: { [WRITER]: true, [COMMAND]: true, [EXCLUSIONS]: true },
    featureSettings: { [EXCLUSIONS]: { policyJson: JSON.stringify({ rules }) } },
  };
}
function embeddedDocument(): { frame: HTMLIFrameElement; doc: Document } {
  const frame = document.createElement('iframe'); document.body.append(frame);
  const doc = frame.contentDocument!;
  // happy-dom does not implement Window.frameElement; model the native
  // relationship explicitly, without changing production identity checks.
  Object.defineProperty(doc.defaultView!, 'frameElement', { configurable: true, value: frame });
  Object.defineProperty(doc, 'location', { configurable: true, value: new URL(PAGE_URL) });
  return { frame, doc };
}

beforeEach(() => {
  vi.resetAllMocks(); setUrl(PAGE_URL); document.body.innerHTML = '<form><input name="title"></form>';
  state = { featureToggles: { [WRITER]: true, [COMMAND]: true } };
  mocks.get.mockImplementation(async () => state);
});
afterEach(async () => {
  await Promise.all(scopes.splice(0).map((value) => value.dispose()));
  vi.restoreAllMocks(); document.body.innerHTML = '';
});

describe('independent native-actions activation (real storage boundary)', () => {
  it('owns a distinct capability and needs no exporter or draft-editor consent', async () => {
    expect(SAVED_SEARCH_NATIVE_ACTIONS_ID).toBe(WRITER);
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBeUndefined();
    state = { featureToggles: { [WRITER]: true, [COMMAND]: true, 'saved-search-exporter': false, 'saved-search-draft-editor': false } };
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBeUndefined();
  });

  it.each([
    {}, { [COMMAND]: true }, { [COMMAND]: true, 'saved-search-exporter': true },
    { [COMMAND]: true, 'saved-search-draft-editor': true, 'field-option-inspector': true },
    { [COMMAND]: true, [WRITER]: false }, { [COMMAND]: false, [WRITER]: true },
    { [COMMAND]: true, [WRITER]: 'true' }, { [WRITER]: true }, null, [],
  ])('does not infer native-action consent from defaults or other feature choices: %j', async (toggles) => {
    state = { featureToggles: toggles };
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toMatch(/Enable/);
  });

  it('checks fresh preferences on every action and fails closed on storage errors', async () => {
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBeUndefined();
    state = { featureToggles: { [COMMAND]: true } };
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toMatch(/Enable/);
    mocks.get.mockRejectedValue(new Error('Private storage failure detail'));
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBe('Saved Search native action authorization could not be verified.');
    expect(mocks.get).toHaveBeenCalledTimes(3);
    expect(mocks.get).toHaveBeenLastCalledWith(['featureToggles', 'featureSettings']);
  });

  it.each([WRITER, COMMAND, '*'])('honors the active exclusion of %s', async (id) => {
    exclude([{ featureIds: [id], accountIds: ['12345'] }]);
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toMatch(/excluded/);
  });

  it('blocks applicable unknown-role rules, not unrelated, disabled or inactive policies', async () => {
    exclude([{ featureIds: [WRITER], accountIds: ['12345'], roles: ['Administrator'] }]);
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toMatch(/role exclusion/);
    exclude([{ featureIds: [WRITER], roles: ['Administrator'] }]);
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toMatch(/role exclusion/);
    exclude([{ featureIds: [WRITER], accountIds: ['99999'], roles: ['Administrator'] }]);
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBeUndefined();
    exclude([{ featureIds: [WRITER], roles: ['Administrator'], enabled: false }]);
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBeUndefined();
    exclude([{ featureIds: ['saved-search-exporter'], accountIds: ['12345'] }]);
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBeUndefined();
    state.featureToggles = { [WRITER]: true, [COMMAND]: true, [EXCLUSIONS]: false };
    state.featureSettings = { [EXCLUSIONS]: { policyJson: '{invalid' } };
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBeUndefined();
  });

  it.each([
    '{', '{"rules":[null]}', '{"rules":[{"featureIds":["saved-search-native-actions"]}]}', 3,
    '{"rules":[{"featureIds":["saved-search-native-actions"],"accountIds":["12345",3]}]}',
    '{"rules":[{"featureIds":["saved-search-native-actions"],"roles":"Administrator","accountIds":["12345"]}]}',
    '{"rules":[{"featureIds":["saved-search-native-actions"],"environments":["misspelled"]}]}',
    '{"rules":[{"featureIds":["saved-search-native-actions"],"pageTypes":["misspelled"]}]}',
    '{"rules":[{"featureIds":["saved-search-native-actions"],"roles":["Administrator"],"enabled":"false"}]}',
    '{"rules":[{"featureIds":["saved-search-native-actions"],"roles":["Administrator"],"unknownRestriction":true}]}',
  ])('rejects invalid or partially discarded active policy data: %j', async (policyJson) => {
    state = {
      featureToggles: { [WRITER]: true, [COMMAND]: true, [EXCLUSIONS]: true },
      featureSettings: { [EXCLUSIONS]: { policyJson } },
    };
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBeDefined();
  });

  it.each([null, [], 4, { [EXCLUSIONS]: null }, { [EXCLUSIONS]: [] }])('rejects malformed active settings containers: %j', async (settings) => {
    state = { featureToggles: { [WRITER]: true, [COMMAND]: true, [EXCLUSIONS]: true }, featureSettings: settings };
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toMatch(/invalid/);
  });

  it.each([undefined, '', '  ', '{"rules":[]}'])('accepts a genuinely empty policy: %j', async (policyJson) => {
    state = {
      featureToggles: { [WRITER]: true, [COMMAND]: true, [EXCLUSIONS]: true },
      featureSettings: { [EXCLUSIONS]: { policyJson } },
    };
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBeUndefined();
  });

  it('does not interpret a malformed exclusion activation value as inactive', async () => {
    state = { featureToggles: { [WRITER]: true, [COMMAND]: true, [EXCLUSIONS]: 'true' } };
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toMatch(/invalid/);
  });

  it.each(['search.nl', 'savedsearch.nl', 'savedsearchresults.nl', 'savedsearchlist.nl', 'searchresults.nl'])('allows the recognized native search route %s', async (path) => {
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL.replace('search.nl', path))).toBeUndefined();
  });

  it.each([
    'http://12345.app.netsuite.com/app/common/search/search.nl',
    'https://evil.example/app/common/search/search.nl',
    'https://12345.app.netsuite.com.evil.example/app/common/search/search.nl',
    'https://12345.app.netsuite-staging.com/app/common/search/search.nl',
    'https://user:password@12345.app.netsuite.com/app/common/search/search.nl',
    'https://12345.app.netsuite.com:444/app/common/search/search.nl',
    'https://12345.app.netsuite.com/app/center/card.nl',
    'https://12345.app.netsuite.com/next/app/common/search/search.nl',
    'https://12345.app.netsuite.com/app/common/search/search.nl/extra',
    'https://12345.app.netsuite.com/app/common/search/search.nl.evil',
  ])('rejects a wrong host/profile/route without reading preferences: %s', async (url) => {
    expect(await getSavedSearchNativeAuthorizationError(url)).toBeDefined();
    expect(mocks.get).not.toHaveBeenCalled();
    registerSavedSearchNativeRuntime(document, url, scope());
    expect(getSavedSearchNativeRuntimeSignal(url)).toBeUndefined();
  });
});

describe('native-actions runtime lifetime (real scopes, synthetic documents)', () => {
  it('does not grant runtime authority from stored preferences or a DOM marker', async () => {
    document.documentElement.setAttribute('data-nsp-saved-search-native-actions', 'enabled');
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBeUndefined();
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBeUndefined();
    document.documentElement.removeAttribute('data-nsp-saved-search-native-actions');
  });

  it('registers enable/page hooks idempotently, without storage or native dispatch', () => {
    const owningScope = scope(); const add = vi.spyOn(owningScope, 'add');
    const click = vi.spyOn(HTMLElement.prototype, 'click');
    registerSavedSearchNativeRuntime(document, PAGE_URL, owningScope);
    registerSavedSearchNativeRuntime(document, PAGE_URL, owningScope);
    expect(add).toHaveBeenCalledTimes(1);
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBe(owningScope.signal);
    expect(mocks.get).not.toHaveBeenCalled(); expect(click).not.toHaveBeenCalled();
  });

  it('revokes synchronously on pause/disable even if stored preferences remain true', async () => {
    const owningScope = grant(); const disposal = owningScope.dispose();
    expect(owningScope.signal.aborted).toBe(true);
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBeUndefined();
    expect(await getSavedSearchNativeAuthorizationError(PAGE_URL)).toBeUndefined();
    await disposal;
    registerSavedSearchNativeRuntime(document, PAGE_URL, owningScope);
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBeUndefined();
  });

  it('does not let obsolete cleanup revoke a replacement enabled scope', async () => {
    const oldScope = grant(); const currentScope = grant();
    await oldScope.dispose();
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBe(currentScope.signal);
    await currentScope.dispose(); expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBeUndefined();
  });

  it('rejects an incorrect initial URL and grants only the actual current document', () => {
    registerSavedSearchNativeRuntime(document, PAGE_URL.replace('42', '43'), scope());
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBeUndefined();
    const inert = document.implementation.createHTMLDocument('Inert');
    Object.defineProperty(inert, 'location', { configurable: true, value: new URL(PAGE_URL) });
    registerSavedSearchNativeRuntime(inert, PAGE_URL, scope());
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL, inert)).toBeUndefined();
  });

  it.each(['?id=43&e=T', '?id=42&e=T#changed'])('retires an observed navigation mismatch, including %s', (suffix) => {
    grant(); setUrl(PAGE_URL.slice(0, PAGE_URL.indexOf('?')) + suffix);
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBeUndefined();
    setUrl(PAGE_URL); expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBeUndefined();
  });

  it('rejects document-root replacement even when the URL and old DOM content match', () => {
    grant(); const root = document.documentElement; const replacement = root.cloneNode(true);
    document.removeChild(root); document.appendChild(replacement);
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBeUndefined();
    document.removeChild(replacement); document.appendChild(root);
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBeUndefined();
  });

  it('rejects an inaccessible current URL without leaking the underlying exception', () => {
    grant(); vi.spyOn(document, 'location', 'get').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL)).toBeUndefined();
  });

  it('binds a child document to the exact connected iframe', () => {
    const { frame, doc } = embeddedDocument(); const owningScope = grant(doc);
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL, doc)).toBe(owningScope.signal);
    frame.remove(); expect(getSavedSearchNativeRuntimeSignal(PAGE_URL, doc)).toBeUndefined();
    document.body.append(frame); expect(getSavedSearchNativeRuntimeSignal(PAGE_URL, doc)).toBeUndefined();
  });

  it('rejects same-iframe document replacement even when old document nodes stay connected', () => {
    const { frame, doc } = embeddedDocument(); grant(doc);
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL, doc)).toBeDefined();
    Object.defineProperty(frame, 'contentDocument', { configurable: true, value: document.implementation.createHTMLDocument('Replacement') });
    expect(doc.documentElement.isConnected).toBe(true);
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL, doc)).toBeUndefined();
  });

  it('refuses a changed or inaccessible frame identity', () => {
    const first = embeddedDocument(); grant(first.doc);
    Object.defineProperty(first.doc.defaultView!, 'frameElement', { configurable: true, value: null });
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL, first.doc)).toBeUndefined();
    const second = embeddedDocument();
    Object.defineProperty(second.doc.defaultView!, 'frameElement', { configurable: true, get: () => { throw new DOMException('Blocked', 'SecurityError'); } });
    registerSavedSearchNativeRuntime(second.doc, PAGE_URL, scope());
    expect(getSavedSearchNativeRuntimeSignal(PAGE_URL, second.doc)).toBeUndefined();
  });
});
