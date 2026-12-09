import { describe, expect, it, vi } from 'vitest';
import {
  COMMAND_CENTER_SHORTCUT_RELAY_MESSAGE,
  COMMAND_CENTER_SHORTCUT_RELAY_SOURCE,
  COMMAND_CENTER_SHORTCUT_RELAY_VERSION,
  createCommandCenterShortcutRelayRequest,
  isCommandCenterShortcutRelayRequest,
  isCommandCenterShortcutRelayWindowTarget,
  isNextEmbeddedClassicChildUrl,
  type CommandCenterShortcutRelayRequest,
} from '../src/core/messaging/command-center-shortcut-relay';

const TOP_URL =
  'https://td3050000.app.netsuite.com/next/app/common/search/search.nl?id=1823&cu=T&e=T';
const CHILD_URL =
  'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=1823&cu=T&e=T&noNextRedirect=T&classicIframe=T&traceId=abc';

function request(
  overrides: Record<string, unknown> = {},
): CommandCenterShortcutRelayRequest {
  return {
    childUrl: CHILD_URL,
    correlationId: 'shortcut_12345678',
    expectedTopUrl: TOP_URL,
    expiresAt: Date.now() + 5_000,
    source: COMMAND_CENTER_SHORTCUT_RELAY_SOURCE,
    type: COMMAND_CENTER_SHORTCUT_RELAY_MESSAGE,
    version: COMMAND_CENTER_SHORTCUT_RELAY_VERSION,
    ...overrides,
  } as CommandCenterShortcutRelayRequest;
}

describe('Next Classic iframe Command Center shortcut relay', () => {
  it('accepts only the exact same-origin embedded Classic child route', () => {
    expect(isNextEmbeddedClassicChildUrl(CHILD_URL, TOP_URL)).toBe(true);
    expect(isNextEmbeddedClassicChildUrl(
      CHILD_URL.replace('classicIframe=T', 'classicIframe=F'),
      TOP_URL,
    )).toBe(false);
    expect(isNextEmbeddedClassicChildUrl(
      CHILD_URL.replace('noNextRedirect=T', 'noNextRedirect=F'),
      TOP_URL,
    )).toBe(false);
    expect(isNextEmbeddedClassicChildUrl(
      CHILD_URL.replace('td3050000.app.netsuite.com', 'example.com'),
      TOP_URL,
    )).toBe(false);
    expect(isNextEmbeddedClassicChildUrl(
      CHILD_URL,
      'https://td3050000.app.netsuite.com/next/sales-order/6606',
    )).toBe(false);
  });

  it('creates and strictly validates a correlated, short-lived request', () => {
    vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce('12345678-1234-1234-1234-123456789abc');
    const created = createCommandCenterShortcutRelayRequest(CHILD_URL, TOP_URL);

    expect(created).toMatchObject({
      childUrl: CHILD_URL,
      correlationId: '12345678-1234-1234-1234-123456789abc',
      expectedTopUrl: TOP_URL,
      source: COMMAND_CENTER_SHORTCUT_RELAY_SOURCE,
      type: COMMAND_CENTER_SHORTCUT_RELAY_MESSAGE,
      version: COMMAND_CENTER_SHORTCUT_RELAY_VERSION,
    });
    expect(isCommandCenterShortcutRelayRequest(request())).toBe(true);
    expect(isCommandCenterShortcutRelayRequest(request({ extra: true }))).toBe(false);
    expect(isCommandCenterShortcutRelayRequest(request({ expiresAt: Date.now() }))).toBe(false);
    expect(isCommandCenterShortcutRelayRequest(request({ childUrl: TOP_URL }))).toBe(false);
    expect(() => createCommandCenterShortcutRelayRequest(TOP_URL, TOP_URL))
      .toThrow('not a supported Next Classic iframe');
  });

  it('accepts only an exact same-origin source window and iframe URL', () => {
    const message = request();
    const context = {
      currentTopUrl: TOP_URL,
      eventOrigin: 'https://td3050000.app.netsuite.com',
      frameUrl: CHILD_URL,
      sourceMatchesFrame: true,
    };

    expect(isCommandCenterShortcutRelayWindowTarget(
      message,
      context,
    )).toBe(true);
    expect(isCommandCenterShortcutRelayWindowTarget(
      message,
      { ...context, sourceMatchesFrame: false },
    )).toBe(false);
    expect(isCommandCenterShortcutRelayWindowTarget(
      message,
      { ...context, eventOrigin: 'https://example.com' },
    )).toBe(false);
    expect(isCommandCenterShortcutRelayWindowTarget(
      message,
      { ...context, frameUrl: CHILD_URL + '&changed=T' },
    )).toBe(false);
    expect(isCommandCenterShortcutRelayWindowTarget(
      message,
      { ...context, currentTopUrl: TOP_URL + '&changed=T' },
    )).toBe(false);
  });
});
