// Shared inert, one-shot reader, embedded lexically in the two MAIN-world runners.
// Client N/record long-text access replaces literal <br> with LF. Never use that
// representation as a source, stale-value hash, backup, or verification baseline.
(async function (id, urlModule, guard, expiresAt) {
  var type = 'customrecord_nx_configuration', field = 'custrecord_nx_json';
  var limit = 5000000;
  function fail(message) { var error = new Error('FSM exact source: ' + message); error.code = 'FSM_EXACT_INCOMPLETE'; throw error; }
  function check() { guard(); if (Date.now() >= expiresAt) fail('request expired.'); }
  check();
  if (!/^[1-9]\d{0,19}$/.test(id)) fail('invalid record ID.');
  var resolved = new URL(urlModule.resolveRecord({ recordType: type, recordId: id, isEditMode: false }), location.origin);
  if (resolved.origin !== location.origin || resolved.username || resolved.password || resolved.hash
    || resolved.pathname !== '/app/common/custom/custrecordentry.nl'
    || resolved.searchParams.getAll('id').length !== 1 || resolved.searchParams.get('id') !== id
    || resolved.searchParams.getAll('rectype').length !== 1 || !/^[1-9]\d{0,19}$/.test(resolved.searchParams.get('rectype'))) fail('unproven record URL.');
  var url = new URL(resolved.origin + resolved.pathname);
  url.searchParams.set('id', id); url.searchParams.set('rectype', resolved.searchParams.get('rectype')); url.searchParams.set('xml', 'T');
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, Math.max(0, Math.min(10000, expiresAt - Date.now())));
  try {
    check();
    var response = await fetch(url.href, { method: 'GET', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
      headers: { Accept: 'application/xml,text/xml' }, signal: controller.signal });
    check();
    if (response.status === 401 || response.status === 403) { var denied = new Error('FSM record XML access denied.'); denied.name = 'INSUFFICIENT_PERMISSION'; throw denied; }
    if (!response.ok || response.redirected) fail('record XML unavailable.');
    if (response.url && new URL(response.url).href !== url.href) fail('response target changed.');
    if (!/^(?:application|text)\/xml(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) fail('expected record XML.');
    if (Number(response.headers.get('content-length')) > limit) fail('XML exceeds the existing 5000000-byte limit.');
    // Bound the incoming stream as well as its decoded source, including chunked responses.
    var reader = response.body && response.body.getReader();
    var text = '', bytes = 0;
    if (!reader) fail('bounded response streaming unavailable.');
    try {
      var decoder = new TextDecoder('utf-8', { fatal: true });
      while (true) {
        var chunk = await reader.read(); check();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > limit) fail('XML exceeds the existing 5000000-byte limit.');
        text += decoder.decode(chunk.value, { stream: true });
      }
      text += decoder.decode();
    } finally { await reader.cancel().catch(function () {}); reader.releaseLock(); }
    check();
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) fail('XML declarations are unsupported.');
    var xml = new DOMParser().parseFromString(text, 'application/xml');
    if (xml.querySelector('parsererror')) fail('malformed record XML.');
    var records = xml.getElementsByTagName('record');
    if (records.length !== 1 || records[0].getAttribute('id') !== id || records[0].getAttribute('recordType') !== type) fail('record identity mismatch.');
    var record = records[0];
    function ownField(name, optional) {
      var nodes = Array.from(record.children).filter(function (node) { return node.tagName === name; });
      if (optional && !nodes.length) return '';
      if (nodes.length !== 1 || Array.from(nodes[0].childNodes).some(function (node) { return node.nodeType !== 3 && node.nodeType !== 4; })) fail('missing or ambiguous ' + name + '.');
      return nodes[0].textContent;
    }
    ownField(field);
    var name = ownField('name'), externalId = ownField('externalid', true), inactive = ownField('isinactive');
    if (name.length > 1024 || externalId.length > 1024 || !/^[TF]$/.test(inactive)) fail('invalid metadata.');
    // XML DOM parsing normalizes CR/CRLF. Walk validated lexical tokens so the
    // selected text retains its original whitespace. Decode XML entities once;
    // CDATA is already text. HTML, formulas and embedded scripts remain data.
    var tokens = /<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<\/?[^<>"']*(?:"[^"]*"[^<>"']*|'[^']*'[^<>"']*)*>|[^<]+/g;
    var stack = [], source = '', captures = 0, match, consumed = 0;
    function decode(value) {
      return value.replace(/&(#x[\da-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, function (_entity, key) {
        if (key[0] === '#') return String.fromCodePoint(key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1)));
        return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[key];
      });
    }
    while ((match = tokens.exec(text))) {
      if (match.index !== consumed) fail('unsupported XML token.');
      consumed = tokens.lastIndex;
      var token = match[0], capture = stack.length >= 2 && stack[stack.length - 2] === 'record' && stack[stack.length - 1] === field;
      if (token.startsWith('<![CDATA[')) { if (capture) source += token.slice(9, -3); }
      else if (token.startsWith('<!--') || token.startsWith('<?')) { if (capture) fail('unexpected source markup.'); }
      else if (token.startsWith('</')) stack.pop();
      else if (token[0] === '<') {
        var tag = /^<([^\s/>]+)/.exec(token)[1];
        if (capture) fail('unexpected source element.');
        if (stack[stack.length - 1] === 'record' && tag === field) captures++;
        if (!/\/\s*>$/.test(token)) stack.push(tag);
      } else if (capture) source += decode(token);
    }
    if (consumed !== text.length || captures !== 1 || source.length > limit) fail('incomplete source.');
    check();
    return { id: id, name: name, externalId: externalId, isInactive: inactive === 'T', source: source };
  } finally { clearTimeout(timer); controller.abort(); }
})
