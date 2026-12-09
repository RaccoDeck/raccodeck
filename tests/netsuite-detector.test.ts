// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import {
  detectNetSuiteEnvironment,
  detectNetSuitePageType,
  extractAccountId,
  getNetSuiteUrlContext,
  getSiblingEnvironmentTargets,
  isNetSuiteHostname,
  resolveSiblingEnvironmentUrl,
} from '../src/core/netsuite/detector';
import { matchesWebExtensionMatchPattern, NETSUITE_MATCH_PATTERNS } from '../src/core/netsuite/hosts';
import { getNetSuiteRecordActionContext } from '../src/core/netsuite/record-context';

describe('netsuite detector', () => {
  it('recognizes NetSuite hosts and account environments', () => {
    expect(isNetSuiteHostname('1234567.app.netsuite.com')).toBe(true);
    expect(extractAccountId('1234567-sb2.app.netsuite.com')).toBe('1234567_SB2');
    expect(detectNetSuiteEnvironment('1234567.app.netsuite.com')).toBe('production');
    expect(detectNetSuiteEnvironment('1234567-sb2.app.netsuite.com')).toBe('sandbox');
    expect(detectNetSuiteEnvironment('1234567-rp.app.netsuite.com')).toBe('release-preview');
    expect(detectNetSuiteEnvironment('tstdrv123.app.netsuite.com')).toBe('test-drive');
    expect(extractAccountId('td3050000.app.netsuite.com')).toBe('TD3050000');
    expect(extractAccountId('tstdrv123.app.netsuite.com')).toBe('TSTDRV123');
    expect(extractAccountId('1234567-sb2-rp.app.netsuite.com')).toBe('1234567_SB2_RP');
    expect(extractAccountId('system.netsuite.com')).toBeUndefined();
    expect(detectNetSuiteEnvironment('td3050000.app.netsuite.com')).toBe('test-drive');
  });

  it('matches real nested NetSuite app hosts with extension match patterns', () => {
    const url = 'https://td3050000.app.netsuite.com/app/center/card.nl?sc=-29&whence=';

    expect(matchesWebExtensionMatchPattern('*://*.netsuite.com/*', url)).toBe(true);
    expect(NETSUITE_MATCH_PATTERNS.some((pattern) => matchesWebExtensionMatchPattern(pattern, url))).toBe(true);
    expect(NETSUITE_MATCH_PATTERNS.some((pattern) => matchesWebExtensionMatchPattern(
      pattern,
      'http://td3050000.app.netsuite.com/app/center/card.nl',
    ))).toBe(false);
  });

  it('classifies common NetSuite page types', () => {
    expect(detectNetSuitePageType('https://123.app.netsuite.com/app/center/card.nl?sc=-29')).toBe('home');
    expect(detectNetSuitePageType('https://123.app.netsuite.com/app/common/search/search.nl?id=1')).toBe('saved-search');
    expect(detectNetSuitePageType('https://123.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=1823')).toBe(
      'saved-search',
    );
    expect(detectNetSuitePageType(
      'https://123.app.netsuite.com/app/common/search/adhocsearchresults.nl?noNextRedirect=T&classicIframe=T',
    )).toBe('saved-search');
    expect(detectNetSuitePageType('https://123.app.netsuite.com/app/common/search/savedsearchlist.nl?searchid=-111')).toBe(
      'saved-search',
    );
    expect(detectNetSuitePageType('https://123.app.netsuite.com/app/common/scripting/script.nl?id=1')).toBe('script');
    expect(detectNetSuitePageType('https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1')).toBe('record');
    expect(detectNetSuitePageType('https://123.app.netsuite.com/next/home')).toBe('home');
    expect(detectNetSuitePageType('https://123.app.netsuite.com/next/sales-order/6606')).toBe('record');
  });

  it('returns a complete URL context', () => {
    const context = getNetSuiteUrlContext('https://1234567-sb1.app.netsuite.com/app/common/search/search.nl?id=42');
    expect(context).toMatchObject({
      accountId: '1234567_SB1',
      domainProfile: 'production',
      environment: 'sandbox',
      isNetSuite: true,
      pageType: 'saved-search',
    });

    const internalStagingContext = getNetSuiteUrlContext(
      'https://1234567.app.netsuite-staging.com/app/center/card.nl',
    );
    expect(internalStagingContext).toMatchObject({
      domainProfile: 'internal-staging',
      environment: 'unknown',
      isNetSuite: false,
      pageType: 'unknown',
    });

    const nextContextFromExtensionDocument = getNetSuiteUrlContext(
      'https://td3050000.app.netsuite.com/next/sales-order/6606',
      document,
    );
    expect(nextContextFromExtensionDocument).toMatchObject({
      accountId: 'TD3050000',
      environment: 'test-drive',
      pageType: 'record',
      uiMode: 'next',
    });
  });

  it('classifies record action contexts without treating every app page as actionable', () => {
    document.body.innerHTML = '<div class="uir-buttons"><button>Actions</button></div>';

    expect(getNetSuiteRecordActionContext('https://123.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=205&id=2')).toMatchObject({
      isEligibleRecordPage: true,
      recordFamily: 'custom-record-entry',
      recordId: '2',
      rectype: '205',
    });
    expect(getNetSuiteRecordActionContext('https://123.app.netsuite.com/app/accounting/transactions/custom.nl?customtype=17&id=44')).toMatchObject({
      customtype: '17',
      isEligibleRecordPage: true,
      recordFamily: 'custom-transaction',
    });
    expect(getNetSuiteRecordActionContext('https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1')).toMatchObject({
      isEligibleRecordPage: true,
      recordFamily: 'transaction',
    });
    expect(getNetSuiteRecordActionContext('https://123.app.netsuite.com/next/sales-order/6606')).toMatchObject({
      isEligibleRecordPage: true,
      isTransaction: true,
      pageType: 'record',
      recordFamily: 'transaction',
      recordId: '6606',
      recordType: 'salesorder',
    });
    expect(getNetSuiteRecordActionContext('https://123.app.netsuite.com/app/setup/other.nl?id=5')).toMatchObject({
      isEligibleRecordPage: false,
      recordFamily: 'unknown',
    });
  });

  it('detects NetSuite Next wrappers and extracts target document from classicIframe', async () => {
    const { isNetSuiteNext, getTargetDocument } = await import('../src/core/netsuite/ui-mode');

    expect(isNetSuiteNext(document)).toBe(false);
    expect(getTargetDocument(document)).toBe(document);

    // Simulate NetSuite Next page with classicIframe
    const iframe = document.createElement('iframe');
    iframe.id = 'classicIframe';
    document.body.appendChild(iframe);

    expect(isNetSuiteNext(document)).toBe(true);
    if (iframe.contentDocument) {
      expect(getTargetDocument(document)).toBe(iframe.contentDocument);
    }
  });

  it('resolves sibling environment URLs and targets accurately', () => {
    const prodUrl = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
    expect(resolveSiblingEnvironmentUrl(prodUrl, 'sb1')).toBe(
      'https://1234567-sb1.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
    );
    expect(resolveSiblingEnvironmentUrl(prodUrl, 'sb2')).toBe(
      'https://1234567-sb2.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
    );
    expect(resolveSiblingEnvironmentUrl(prodUrl, 'rp')).toBe(
      'https://1234567-rp.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
    );
    expect(resolveSiblingEnvironmentUrl(prodUrl, 'prd')).toBeUndefined();

    const sb1Url = 'https://1234567-sb1.app.netsuite.com/app/common/search/search.nl?id=2';
    expect(resolveSiblingEnvironmentUrl(sb1Url, 'prd')).toBe(
      'https://1234567.app.netsuite.com/app/common/search/search.nl?id=2',
    );
    expect(resolveSiblingEnvironmentUrl(sb1Url, 'sb2')).toBe(
      'https://1234567-sb2.app.netsuite.com/app/common/search/search.nl?id=2',
    );
    expect(resolveSiblingEnvironmentUrl(sb1Url, 'sb1')).toBeUndefined();

    const testDriveUrl = 'https://tstdrv123.app.netsuite.com/app/center/card.nl';
    expect(resolveSiblingEnvironmentUrl(testDriveUrl, 'sb1')).toBeUndefined();
    expect(resolveSiblingEnvironmentUrl('not-a-url', 'sb1')).toBeUndefined();

    const targets = getSiblingEnvironmentTargets(prodUrl);
    expect(targets).toHaveLength(4);
    expect(targets.map((t) => t.key)).toEqual(['sb1', 'sb2', 'sb3', 'rp']);

    const sbTargets = getSiblingEnvironmentTargets(sb1Url);
    expect(sbTargets).toHaveLength(4);
    expect(sbTargets.map((t) => t.key)).toEqual(['prd', 'sb2', 'sb3', 'rp']);
  });
});
