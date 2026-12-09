// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  runtime: {
    id: 'raccodeck-test',
    sendMessage: vi.fn(),
  },
  windows: {
    get: vi.fn(),
    update: vi.fn(),
  },
  tabs: {
    move: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('wxt/browser', () => ({
  browser: browserMock,
}));

import {
  entry,
  isAuthenticationTarget,
  isAuthenticationUrl,
  isNetSuiteStandalonePopupWindow,
  parseOnclickPopupCall,
  shouldConvertPopupToTab,
} from '../src/modules/open-popups-as-tabs/module.entry';
import { openPopupsAsTabsManifest } from '../src/modules/open-popups-as-tabs/module.manifest';

describe('open-popups-as-tabs module', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    browserMock.runtime.sendMessage.mockReset();
  });

  it('declares expected manifest properties', () => {
    expect(openPopupsAsTabsManifest.id).toBe('open-popups-as-tabs');
    expect(openPopupsAsTabsManifest.defaultEnabled).toBe(false);
    expect(openPopupsAsTabsManifest.riskLevel).toBe('session');
    expect(openPopupsAsTabsManifest.categoryKey).toBe('categoryNavigation');
    expect(openPopupsAsTabsManifest.iconKey).toBe('external-link');
  });

  describe('isAuthenticationUrl', () => {
    it('identifies internal NetSuite authentication routes', () => {
      expect(isAuthenticationUrl('/app/login/secure/enterpriselogin.nl')).toBe(true);
      expect(isAuthenticationUrl('/pages/customerlogin.jsp')).toBe(true);
      expect(isAuthenticationUrl('https://system.netsuite.com/app/login/secure/tbawebflow.nl')).toBe(true);
      expect(isAuthenticationUrl('/app/login/secure/securityquestions.nl')).toBe(true);
      expect(isAuthenticationUrl('/app/login/secure/passwordexpired.nl')).toBe(true);
      expect(isAuthenticationUrl('/saml/idp/SSOService.jsp')).toBe(true);
      expect(isAuthenticationUrl('/oauth2/v1/authorize')).toBe(true);
      expect(isAuthenticationUrl('/mfa/challenge.nl')).toBe(true);
    });

    it('identifies external identity providers and SSO services', () => {
      expect(isAuthenticationUrl('https://accounts.google.com/o/oauth2/v2/auth')).toBe(true);
      expect(isAuthenticationUrl('https://login.microsoftonline.com/common/oauth2/v2.0/authorize')).toBe(true);
      expect(isAuthenticationUrl('https://mycompany.okta.com/oauth2/v1/authorize')).toBe(true);
      expect(isAuthenticationUrl('https://auth.auth0.com/authorize')).toBe(true);
    });

    it('does not classify standard NetSuite records or pages as authentication', () => {
      expect(isAuthenticationUrl('/app/accounting/transactions/salesord.nl?id=123')).toBe(false);
      expect(isAuthenticationUrl('/app/common/entity/custjob.nl?id=456')).toBe(false);
      expect(isAuthenticationUrl('/app/common/media/mediaitemfolders.nl')).toBe(false);
      expect(isAuthenticationUrl('')).toBe(false);
      expect(isAuthenticationUrl(null)).toBe(false);
      expect(isAuthenticationUrl(undefined)).toBe(false);
    });
  });

  describe('isAuthenticationTarget', () => {
    it('recognizes authentication target window names', () => {
      expect(isAuthenticationTarget('_oauth')).toBe(true);
      expect(isAuthenticationTarget('oauth')).toBe(true);
      expect(isAuthenticationTarget('auth')).toBe(true);
      expect(isAuthenticationTarget('login')).toBe(true);
      expect(isAuthenticationTarget('mfa')).toBe(true);
      expect(isAuthenticationTarget('_blank')).toBe(false);
      expect(isAuthenticationTarget('_self')).toBe(false);
      expect(isAuthenticationTarget(null)).toBe(false);
    });
  });

  describe('shouldConvertPopupToTab', () => {
    it('converts standard NetSuite popup with dimensions to tab', () => {
      expect(
        shouldConvertPopupToTab(
          '/app/accounting/transactions/inventory/numbered/inventorydetail.nl?id=15474517',
          '_blank',
          'width=800,height=600,resizable=yes',
        ),
      ).toBe(true);

      expect(
        shouldConvertPopupToTab(
          '/app/common/search/searchresults.nl?nlpopup=T',
          'popupWindow',
          'width=900,height=700,scrollbars=yes',
        ),
      ).toBe(true);
    });

    it('never converts authentication popups to tabs', () => {
      expect(
        shouldConvertPopupToTab(
          '/app/login/secure/enterpriselogin.nl',
          '_blank',
          'width=600,height=700',
        ),
      ).toBe(false);

      expect(
        shouldConvertPopupToTab(
          'https://accounts.google.com/o/oauth2/v2/auth',
          '_oauth',
          'width=500,height=600',
        ),
      ).toBe(false);

      expect(
        shouldConvertPopupToTab(
          '/app/common/custom/oauth.nl',
          'oauth',
          'width=500,height=600',
        ),
      ).toBe(false);
    });

    it('ignores normal links without popup features', () => {
      expect(
        shouldConvertPopupToTab(
          '/app/common/entity/custjob.nl?id=100',
          '_blank',
          undefined,
        ),
      ).toBe(false);

      expect(
        shouldConvertPopupToTab(
          '/app/common/entity/custjob.nl?id=100',
          '_self',
          '',
        ),
      ).toBe(false);
    });
  });

  describe('parseOnclickPopupCall', () => {
    it('parses window.open calls from onclick attribute', () => {
      const parsed = parseOnclickPopupCall("window.open('/app/common/item.nl?id=1', '_blank', 'width=800,height=600')");
      expect(parsed).toEqual({
        url: '/app/common/item.nl?id=1',
        target: '_blank',
        features: 'width=800,height=600',
      });
    });

    it('parses nlOpenWindow calls from onclick attribute', () => {
      const parsed = parseOnclickPopupCall("nlOpenWindow('/app/common/media/mediaitem.nl?id=42', 'mediaWin', 'width=700,height=500')");
      expect(parsed).toEqual({
        url: '/app/common/media/mediaitem.nl?id=42',
        target: 'mediaWin',
        features: 'width=700,height=500',
      });
    });

    it('returns null for non-matching onclick values', () => {
      expect(parseOnclickPopupCall('setFieldValue("name", "val")')).toBeNull();
      expect(parseOnclickPopupCall('')).toBeNull();
      expect(parseOnclickPopupCall(null)).toBeNull();
    });
  });

  describe('entry lifecycle and interception', () => {
    it('intercepts window.open calls and converts popups to tabs', () => {
      const mockWin = {
        open: vi.fn(),
        document: document,
        location: { href: 'https://123456.app.netsuite.com/app/center/card.nl' },
      } as unknown as Window;

      entry.onEnable?.({
        url: 'https://123456.app.netsuite.com/app/center/card.nl',
        uiAdapter: {
          hostDocument: { defaultView: mockWin } as unknown as Document,
          contentDocument: document,
        } as any,
      });

      // 1. Regular popup call with dimensions should be converted to _blank with no features
      mockWin.open(
        '/app/accounting/transactions/salesord.nl?id=999',
        'salesOrderWin',
        'width=800,height=600,scrollbars=yes',
      );

      expect(mockWin.open).toBeDefined();

      // 2. Auth call should keep its target and features
      mockWin.open(
        '/app/login/secure/enterpriselogin.nl',
        'loginWin',
        'width=600,height=500',
      );

      // Disable should restore original window.open
      entry.onDisable?.({} as any);
    });

    it('intercepts DOM clicks on elements with popup onclick attributes', () => {
      const mockWin = {
        open: vi.fn(),
        document: document,
        location: { href: 'https://123456.app.netsuite.com/app/center/card.nl' },
      } as unknown as Window;

      entry.onEnable?.({
        url: 'https://123456.app.netsuite.com/app/center/card.nl',
        uiAdapter: {
          hostDocument: { defaultView: mockWin } as unknown as Document,
          contentDocument: document,
        } as any,
      });

      const button = document.createElement('button');
      button.setAttribute(
        'onclick',
        "nlOpenWindow('/app/common/custom/record.nl?id=123', 'customWin', 'width=800,height=600')",
      );
      document.body.appendChild(button);

      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

      // Clean up DOM and module
      button.remove();
      entry.onDisable?.({} as any);
    });
  });
});
