import { describe, expect, it } from 'vitest';
import { getNetSuiteApplicationDocumentUrl } from '../src/core/netsuite/document-url';

const documentFor = (href: string): Document => ({ location: { href } } as Document);

describe('getNetSuiteApplicationDocumentUrl', () => {
  it('accepts HTTPS NetSuite Classic application pages', () => {
    expect(getNetSuiteApplicationDocumentUrl(documentFor(
      'https://12345.app.netsuite.com/app/common/entity/custjob.nl?id=7',
    ))).toBe('https://12345.app.netsuite.com/app/common/entity/custjob.nl?id=7');
  });

  it('rejects non-application, non-NetSuite, and malformed document URLs', () => {
    expect(getNetSuiteApplicationDocumentUrl(documentFor('https://12345.app.netsuite.com/next/app/home'))).toBeUndefined();
    expect(getNetSuiteApplicationDocumentUrl(documentFor('https://example.com/app/common/entity/custjob.nl'))).toBeUndefined();
    expect(getNetSuiteApplicationDocumentUrl(documentFor('not a URL'))).toBeUndefined();
  });
});
