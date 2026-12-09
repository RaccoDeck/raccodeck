import assert from 'node:assert/strict';

// Tooling evidence only: never a claim of OS/process-wide network isolation.
export function validateLineIdFixtureTransport(report, fixtureUrl) {
  assert.equal(report.schemaVersion, 2, 'Transport receipt schema must be v2');
  assert.equal(report.browserClosed, true, 'Browser shutdown must complete');
  assert.equal(report.proxyClosed, true, 'Proxy shutdown must complete');
  const fixture = new URL(fixtureUrl);
  const required = [fixture.href, new URL('/errors.js', fixture).href, new URL('/fixture.js', fixture).href];
  const allowed = new Set([...required, new URL('/favicon.ico', fixture).href]);
  assert.ok(Array.isArray(report.interceptedRequests), 'Required authored responses missing');
  for (const item of report.interceptedRequests) {
    assert.equal(item.method, 'GET', 'Only authored GET resources permitted');
    assert.ok(allowed.has(item.url), 'Page request must match exact allowlist');
    assert.equal(item.allowed, true, 'Page request must be explicitly allowed');
    assert.equal(item.fulfilled, true, 'Every authored response must fulfill successfully');
  }
  for (const url of required) assert.ok(report.interceptedRequests.some(item => item.url === url), 'Required authored response missing');
  assert.ok(Array.isArray(report.deniedRequests), 'Proxy refusal receipts missing');
  let refusedConnects = 0;
  for (const item of report.deniedRequests) {
    assert.equal(item.source, 'fallback-proxy', 'Unexpected refusal source');
    assert.equal(item.responseStatus, 403, 'Every proxy path must be refused');
    assert.equal(item.responseCompleted, true, 'Proxy refusal must complete');
    assert.equal(item.forwarded, false, 'Proxy must never forward');
    assert.equal(item.tunnelAccepted, false, 'Proxy must never accept a tunnel');
    assert.equal(typeof item.target, 'string', 'Proxy target required');
    assert.ok(['CONNECT', 'GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'].includes(item.method), 'Unknown proxy method');
    if (item.method === 'CONNECT') {
      const target = new URL('https://' + item.target);
      assert.ok(target.pathname === '/' && !target.search && !target.hash && !target.username && !target.password
        && item.target.trim() === item.target && !item.target.includes('/') && /:\d+$/.test(item.target), 'CONNECT authority must be exact');
      refusedConnects++;
    } else {
      const target = new URL(item.target);
      assert.ok(!target.username && !target.password && item.target.trim() === item.target, 'Proxy application credentials or ambiguous target forbidden');
      assert.ok(['http:', 'https:'].includes(target.protocol), 'Proxy application target must be HTTP(S)');
      assert.notEqual(target.hostname, fixture.hostname, 'Synthetic application request reached fallback proxy');
    }
  }
  return { contract: 'authored-fulfillment-deny-proxy-v2', authoredResponses: report.interceptedRequests.length, refusedConnects };
}
