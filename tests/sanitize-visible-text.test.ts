import { describe, expect, it } from 'vitest';
import { createVisibleTextSanitizer, sanitizeVisibleText } from '../src/core/netsuite/url-sanitization';

describe('sanitizeVisibleText', () => {
  it('normalizes, redacts embedded NetSuite URL secrets, and bounds output', () => {
    const value = '  Script   https://example.app.netsuite.com/app/site/hosting/scriptlet.nl?id=1&token=secret.  ';

    expect(sanitizeVisibleText(value)).toBe(
      'Script https://example.app.netsuite.com/app/site/hosting/scriptlet.nl?id=1.',
    );
    expect(sanitizeVisibleText(value, { limit: 12 })).toBe('Script https');
  });

  it('can preserve source whitespace for serializers that already normalized their input', () => {
    expect(sanitizeVisibleText('A  B\nhttps://example.app.netsuite.com/app.nl?csrf=secret', { normalize: false }))
      .toBe('A  B\nhttps://example.app.netsuite.com/app.nl');
  });

  it('binds feature policies without duplicating the core implementation', () => {
    const sanitizeExportValue = createVisibleTextSanitizer({ limit: 14 });

    expect(sanitizeExportValue('  Value  https://example.app.netsuite.com/app.nl?token=secret  '))
      .toBe('Value https://');
  });
});
