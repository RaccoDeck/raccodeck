import { describe, expect, it } from 'vitest';
import { validateLineIdFixtureTransport } from '../tools/line-id-fixture-transport-policy.mjs';

const url = 'https://synthetic.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
const report = () => ({
  schemaVersion: 2,
  browserClosed: true, proxyClosed: true,
  interceptedRequests: [url, 'https://synthetic.app.netsuite.com/errors.js', 'https://synthetic.app.netsuite.com/fixture.js']
    .map(url => ({ url, method: 'GET', allowed: true, fulfilled: true })),
  deniedRequests: [{ source: 'fallback-proxy', method: 'CONNECT', target: 'synthetic.app.netsuite.com:443',
    responseStatus: 403, responseCompleted: true, forwarded: false, tunnelAccepted: false }],
});

describe('anonymous Line ID fixture final transport policy', () => {
  // Catches the prior overconstraint: a refused local tunnel is not forwarding.
  it('accepts successfully authored page responses with a refused local CONNECT', () => {
    expect(validateLineIdFixtureTransport(report(), url)).toMatchObject({
      contract: 'authored-fulfillment-deny-proxy-v2', authoredResponses: 3, refusedConnects: 1,
    });
  });
  it.each(['browserClosed', 'proxyClosed'])('rejects validation before %s', field => {
    const value = report(); value[field] = false;
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/shutdown/i);
  });
  it.each(['responseStatus', 'responseCompleted', 'forwarded', 'tunnelAccepted'])('fails closed on missing refusal %s', field => {
    const value = report(); delete value.deniedRequests[0][field];
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/refus|forward|tunnel/i);
  });
  it.each([{ responseStatus: 200 }, { responseCompleted: false }, { forwarded: true }, { tunnelAccepted: true }])('rejects an accepted or forwarded proxy path %j', change => {
    const value = report(); Object.assign(value.deniedRequests[0], change);
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/refus|forward|tunnel/i);
  });
  it('rejects synthetic application HTTP reaching the fallback proxy', () => {
    const value = report(); Object.assign(value.deniedRequests[0], { method: 'GET', target: url });
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/application/i);
  });
  it.each(['https://synthetic.app.netsuite.com/unknown.js', 'https://elsewhere.invalid/fixture.js', 'https://synthetic.app.netsuite.com.evil.invalid/fixture.js'])('rejects unexpected page resource %s', extra => {
    const value = report(); value.interceptedRequests.push({ url: extra, method: 'GET', allowed: true, fulfilled: true });
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/allowlist/i);
  });
  it.each(['allowed', 'fulfilled'])('rejects missing %s interception evidence', field => {
    const value = report(); delete value.interceptedRequests[0][field];
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/allow|fulfill/i);
  });
  it('rejects a non-GET request even if marked fulfilled', () => {
    const value = report(); value.interceptedRequests[0].method = 'POST';
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/GET/i);
  });
  it.each([{ resources: [] }, { resources: [url] }])('rejects vacuous or incomplete authored responses $resources', ({ resources }) => {
    const value = report(); value.interceptedRequests = resources.map(url => ({ url, method: 'GET', allowed: true, fulfilled: true }));
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/required/i);
  });
  it('rejects a malformed CONNECT authority, not a hostname substring', () => {
    const value = report(); value.deniedRequests[0].target = 'synthetic.app.netsuite.com:443/ignored';
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/authority/i);
  });
  it.each(['synthetic.app.netsuite.com', 'user@synthetic.app.netsuite.com:443'])('rejects missing-port or credentialed CONNECT %s', target => {
    const value = report(); value.deniedRequests[0].target = target;
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/authority/i);
  });
  it('rejects credentialed absolute proxy URLs', () => {
    const value = report(); Object.assign(value.deniedRequests[0], { method: 'GET', target: 'https://user@elsewhere.invalid/a' });
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/credential/i);
  });
  it('rejects unrecognized proxy methods', () => {
    const value = report(); Object.assign(value.deniedRequests[0], { method: 'UNKNOWN', target: 'https://elsewhere.invalid/a' });
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/method/i);
  });
  it('rejects an unknown receipt schema rather than applying v2 to old reports', () => {
    const value = report(); value.schemaVersion = 1;
    expect(() => validateLineIdFixtureTransport(value, url)).toThrow(/schema/i);
  });
});
