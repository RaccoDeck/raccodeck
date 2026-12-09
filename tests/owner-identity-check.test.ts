import { describe, expect, it } from 'vitest';
import { containsPrivateIdentity, validateIdentityRules } from '../tools/check-owner-identity.mjs';
import { validatePrivateUatTarget } from '../tools/private-uat-target.mjs';

const rules = { schemaVersion:1, authorName:'RaccoDeck', authorEmail:'git@raccodeck.invalid', forbiddenLiterals:['example-private-person'] };
describe('private identity and UAT boundaries', () => {
  it('detects textual and encoded private markers without retaining real identifiers in fixtures', () => {
    for (const text of ['EXAMPLE-PRIVATE-PERSON', 'example%2Dprivate%2Dperson', 'example\\u002dprivate-person', 'progress:100%\nexample%2Dprivate%2Dperson']) {
      expect(containsPrivateIdentity(Buffer.from(text), rules)).toBe(true);
    }
    expect(containsPrivateIdentity(Buffer.from('example-private-person', 'utf16le'), rules)).toBe(true);
    expect(containsPrivateIdentity(Buffer.from('Required third-party license notice'), rules)).toBe(false);
  });
  it('refuses empty detectors or personal commit metadata', () => {
    expect(() => validateIdentityRules({...rules,forbiddenLiterals:[]})).toThrow();
    expect(() => validateIdentityRules({...rules,authorName:'Example Person'})).toThrow();
  });
  it('requires explicit account approval and exact origin equality', () => {
    const target = {schemaVersion:1,approved:true,account:'TD0000000',origin:'https://td0000000.app.netsuite.com'};
    expect(validatePrivateUatTarget(target)).toEqual({account:target.account,origin:target.origin});
    for (const update of [{approved:false},{origin:'https://td0000001.app.netsuite.com'},{origin:target.origin+'/'},{origin:'https://td0000000.app.netsuite.com.evil.invalid'},{account:'*'}]) {
      expect(() => validatePrivateUatTarget({...target,...update})).toThrow();
    }
  });
});
