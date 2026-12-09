import { describe, expect, it } from 'vitest';
import {
  buildSessionRecoveryAuditEntry,
  getAuthenticatedNetSuiteHost,
  getLoginRedirectUrl,
  isNetSuiteLoginUrl,
} from '../src/modules/session-redirect-recovery/module.entry';
import { sessionRedirectRecoveryManifest } from '../src/modules/session-redirect-recovery/module.manifest';

describe('session redirect recovery', () => {
  it('is a shell-agnostic background feature', () => {
    expect(sessionRedirectRecoveryManifest.netSuiteApis).toEqual(['url']);
    expect(sessionRedirectRecoveryManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(sessionRedirectRecoveryManifest.requiredUiCapabilities).toEqual([]);
  });

  it('detects NetSuite login redirects', () => {
    expect(
      isNetSuiteLoginUrl(
        'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl',
      ),
    ).toBe(true);
    expect(isNetSuiteLoginUrl('https://td3050000.app.netsuite.com/app/center/card.nl')).toBe(false);
    expect(
      isNetSuiteLoginUrl('http://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl'),
    ).toBe(false);
  });

  it('extracts only same-domain app redirects from login URLs', () => {
    expect(
      getLoginRedirectUrl(
        'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcommon%2Fentity%2Femployee.nl%3Fid%3D2716%26whence%3D',
      ),
    ).toBe('https://td3050000.app.netsuite.com/app/common/entity/employee.nl?id=2716&whence=');

    expect(
      getLoginRedirectUrl(
        'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl?redirect=https%3A%2F%2F123.app.netsuite.com%2Fapp%2Fcenter%2Fcard.nl',
      ),
    ).toBeUndefined();
    expect(
      getLoginRedirectUrl(
        'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl?redirect=http%3A%2F%2Ftd3050000.app.netsuite.com%2Fapp%2Fcenter%2Fcard.nl',
      ),
    ).toBeUndefined();
  });

  it('returns an authenticated NetSuite host only for non-login app pages', () => {
    expect(getAuthenticatedNetSuiteHost('https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312')).toBe(
      'td3050000.app.netsuite.com',
    );
    expect(
      getAuthenticatedNetSuiteHost(
        'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl',
      ),
    ).toBeUndefined();
    expect(getAuthenticatedNetSuiteHost('http://td3050000.app.netsuite.com/app/center/card.nl')).toBeUndefined();
  });

  it('rejects credentials and every explicit port before login recovery', () => {
    const loginPath = '/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl';
    expect(isNetSuiteLoginUrl(`https://user:secret@td3050000.app.netsuite.com${loginPath}`)).toBe(false);
    expect(isNetSuiteLoginUrl(`https://td3050000.app.netsuite.com:8443${loginPath}`)).toBe(false);
    expect(isNetSuiteLoginUrl(`https://td3050000.app.netsuite.com:443${loginPath}`)).toBe(false);

    expect(getAuthenticatedNetSuiteHost(
      'https://user:secret@td3050000.app.netsuite.com/app/center/card.nl',
    )).toBeUndefined();
    expect(getAuthenticatedNetSuiteHost(
      'https://td3050000.app.netsuite.com:8443/app/center/card.nl',
    )).toBeUndefined();
    expect(getAuthenticatedNetSuiteHost(
      'https://td3050000.app.netsuite.com:443/app/center/card.nl',
    )).toBeUndefined();
  });

  it('rejects credentialed and explicitly ported redirect targets', () => {
    const loginUrl = 'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl';
    const redirectingTo = (target: string) => `${loginUrl}?redirect=${encodeURIComponent(target)}`;

    expect(getLoginRedirectUrl(redirectingTo(
      'https://user:secret@td3050000.app.netsuite.com/app/center/card.nl',
    ))).toBeUndefined();
    expect(getLoginRedirectUrl(redirectingTo(
      'https://td3050000.app.netsuite.com:8443/app/center/card.nl',
    ))).toBeUndefined();
    expect(getLoginRedirectUrl(redirectingTo(
      'https://td3050000.app.netsuite.com:443/app/center/card.nl',
    ))).toBeUndefined();
    expect(getLoginRedirectUrl(redirectingTo(
      '//td3050000.app.netsuite.com:8443/app/center/card.nl',
    ))).toBeUndefined();
  });

  it('refuses unsafe authorities instead of retaining them in audit URLs', () => {
    const safeTarget = 'https://td3050000.app.netsuite.com/app/center/card.nl';
    expect(() => buildSessionRecoveryAuditEntry(
      'td3050000.app.netsuite.com',
      'https://user:secret@td3050000.app.netsuite.com/app/center/card.nl',
      'error',
    )).toThrow(/exact standard-port NetSuite HTTPS hostname/);
    expect(() => buildSessionRecoveryAuditEntry(
      'td3050000.app.netsuite.com',
      'https://td3050000.app.netsuite.com:443/app/center/card.nl',
      'error',
    )).toThrow(/exact standard-port NetSuite HTTPS hostname/);
    expect(() => buildSessionRecoveryAuditEntry(
      'td3050000.app.netsuite.com',
      safeTarget,
      'error',
      undefined,
      { sourcePageUrl: 'https://td3050000.app.netsuite.com:8443/app/center/card.nl' },
    )).toThrow(/exact standard-port NetSuite HTTPS hostname/);
  });

  it('rejects cross-account audit URLs and non-normalized hostname authorities', () => {
    const hostname = 'td3050000.app.netsuite.com';
    const targetUrl = `https://${hostname}/app/center/card.nl`;
    const otherAccountUrl = 'https://td1234567.app.netsuite.com/app/center/card.nl';

    expect(() => buildSessionRecoveryAuditEntry(
      hostname,
      otherAccountUrl,
      'error',
    )).toThrow(/exact standard-port NetSuite HTTPS hostname/);
    expect(() => buildSessionRecoveryAuditEntry(
      hostname,
      targetUrl,
      'error',
      undefined,
      { sourcePageUrl: otherAccountUrl },
    )).toThrow(/exact standard-port NetSuite HTTPS hostname/);
    expect(() => buildSessionRecoveryAuditEntry(
      `https://${hostname}`,
      targetUrl,
      'error',
    )).toThrow(/normalized NetSuite hostname without an authority/);
  });
});
