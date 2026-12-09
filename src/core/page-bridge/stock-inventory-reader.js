(async function readStockInventory(command, payload, envelope) {
  // Packaged one-shot reader. Never bootstrap a runtime or use a REST fallback.
  var context = null, owner, doc, frame, runtime, query;
  var host = document, hostRoot = host.documentElement, hostBody = host.body;
  var root, body, loader;
  var id = function (v) { var s = typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : v; return typeof s === 'string' && /^[1-9]\d{0,19}$/.test(s) ? s : null; };
  var sessionUserId = function (v) { var s = typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : v; return typeof s === 'string' && s.trim() === s && /^-?[1-9]\d{0,19}$/.test(s) ? s : null; };
  var text = function (v) { return typeof v === 'string' && v.length <= 512 && !/[\u0000-\u001f\u007f]/.test(v) ? v : null; };
  var fail = function (status) { var e = new Error(status); e.inventoryStatus = status; throw e; };
  function classify(error) {
    if (error && error.inventoryStatus) return error.inventoryStatus;
    var code = String(error && (error.code || error.name) || '');
    if (/^(?:INSUFFICIENT_PERMISSION|PERMISSION_VIOLATION|SSS_PERMISSION_VIOLATION)$/.test(code)) return 'denied';
    if (/^(?:SSS_INVALID_SRCH_COL|SSS_INVALID_SRCH_TYPE|INVALID_SEARCH_COLUMN|INVALID_SEARCH_TYPE|SUITEQL_UNSUPPORTED_FIELD)$/.test(code)) return 'unsupported';
    return 'unavailable';
  }
  function identity() {
    var user = runtime && runtime.getCurrentUser();
    var value = { accountId: runtime && runtime.accountId, roleId: id(user && user.role), userId: sessionUserId(user && user.id) };
    if (typeof value.accountId !== 'string' || !/^[a-z\d_-]{1,80}$/i.test(value.accountId) || !value.roleId || !value.userId
      || !new URL(payload.contentUrl).hostname.toLowerCase().startsWith(value.accountId.toLowerCase().replace(/_/g, '-') + '.')) fail('unavailable');
    return value;
  }
  function same(a, b) { return a && b && a.accountId === b.accountId && a.roleId === b.roleId && a.userId === b.userId; }
  function transactionType() {
    var path = new URL(payload.contentUrl).pathname.toLowerCase();
    return path === '/app/accounting/transactions/salesord.nl' ? 'sales-order' : path === '/app/accounting/transactions/purchord.nl' ? 'purchase-order' : null;
  }
  function guard() {
    if (Date.now() >= envelope.expiresAt) fail('timeout');
    if (!owner || !doc || !body || !body.isConnected || owner.document !== doc || doc.documentElement !== root || doc.body !== body
      || host.documentElement !== hostRoot || host.body !== hostBody || window.location.href !== envelope.pageUrl || owner.location.href !== payload.contentUrl
      || new URL(payload.contentUrl).origin !== new URL(envelope.pageUrl).origin
      || (frame && (!frame.isConnected || frame.contentDocument !== doc || frame.contentWindow !== owner
        || new URL(frame.getAttribute('src') || '', envelope.pageUrl).href !== payload.contentUrl))) fail('context-changed');
    if (runtime && context && !same(identity(), context)) fail('context-changed');
  }
  function load(names) {
    guard();
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () { finish({ inventoryStatus: 'timeout' }); }, Math.max(1, Math.min(2000, envelope.expiresAt - Date.now())));
      function finish(error, value) { if (settled) return; settled = true; clearTimeout(timer); if (error) reject(error); else resolve(value); }
      try { loader.call(owner, names, function () {
        if (settled) return;
        try { guard(); finish(null, Array.prototype.slice.call(arguments)); } catch (error) { finish(error); }
      }, function (error) { finish(error || { inventoryStatus: 'unavailable' }); }); } catch (error) { finish(error); }
    });
  }
  function rows(sql, params) {
    guard();
    var result = query.runSuiteQL({ query: sql, params: params }).asMappedResults();
    guard();
    if (!Array.isArray(result)) fail('unsupported');
    return result;
  }
  function unitsFor(item) {
    var u = { state: 'unknown', unitTypeId: id(item.unitstype), stockUnitId: id(item.stockunit), saleUnitId: id(item.saleunit), purchaseUnitId: id(item.purchaseunit),
      stockName: null, stockAbbreviation: null, stockRate: null, baseName: null,
      saleState: 'unknown', saleName: null, saleAbbreviation: null, saleRate: null,
      purchaseState: 'unknown', purchaseName: null, purchaseAbbreviation: null, purchaseRate: null };
    var ids = Array.from(new Set([u.stockUnitId, u.saleUnitId, u.purchaseUnitId].filter(Boolean)));
    if (!u.unitTypeId || !ids.length) return u;
    try {
      // Only the one-to-three placeholder arity varies; identifiers never enter SQL text.
      var found = rows("SELECT * FROM (SELECT internalid, unitstype, unitname, abbreviation, conversionrate, baseunit FROM UnitsTypeUom WHERE unitstype = ? AND (internalid IN ("
        + ids.map(function () { return '?'; }).join(', ') + ") OR baseunit = 'T') ORDER BY internalid) WHERE ROWNUM <= 5", [u.unitTypeId].concat(ids));
      if (found.length > 4 || !found.every(function (r) { return r && typeof r === 'object' && !Array.isArray(r) && id(r.internalid)
        && id(r.unitstype) === u.unitTypeId && (ids.includes(id(r.internalid)) || r.baseunit === 'T' || r.baseunit === true); })) return u;
      var base = found.filter(function (r) { return r.baseunit === 'T' || r.baseunit === true; });
      var baseName = base.length === 1 ? text(base[0].unitname) : null;
      if (base.length !== 1 || base[0].conversionrate !== 1 || !baseName || !baseName.trim()
        || found.filter(function (r) { return id(r.internalid) === id(base[0].internalid); }).length !== 1) return u;
      u.baseName = baseName;
      for (var kind of ['stock', 'sale', 'purchase']) {
        var unitId = u[kind + 'UnitId']; if (!unitId) continue;
        var matches = found.filter(function (r) { return id(r.internalid) === unitId; });
        var unitName = matches.length === 1 ? text(matches[0].unitname) : null;
        if (matches.length !== 1 || typeof matches[0].conversionrate !== 'number' || !Number.isFinite(matches[0].conversionrate)
          || matches[0].conversionrate <= 0 || !unitName || !unitName.trim()) continue;
        u[kind === 'stock' ? 'state' : kind + 'State'] = 'known'; u[kind + 'Rate'] = matches[0].conversionrate;
        u[kind + 'Name'] = unitName; u[kind + 'Abbreviation'] = text(matches[0].abbreviation);
      }
      return u;
    } catch (error) {
      var status = classify(error); if (status === 'timeout' || status === 'context-changed') throw error;
      for (var kind of ['stock', 'sale', 'purchase']) if (u[kind + 'UnitId']) u[kind === 'stock' ? 'state' : kind + 'State'] = status === 'denied' || status === 'unsupported' ? status : 'unknown';
      return u;
    }
  }
  function locationFor() {
    var tx = payload.transaction;
    var result = { status: tx ? 'unavailable' : 'not-requested', locationId: null, transaction: tx || null };
    if (!tx) return result;
    var url = new URL(payload.contentUrl);
    if (!/^\/app\/accounting\/transactions\/(?:salesord|estimate|purchord|trnfrord|custinvc|cashsale)\.nl$/i.test(url.pathname)
      || url.searchParams.get('id') !== tx.id || /^(?:t|true|1)$/i.test(url.searchParams.get('e') || '') || url.searchParams.get('memdoc') === 'T') return result;
    try {
      var found = rows('SELECT * FROM (SELECT item, uniquekey, inventorylocation, location, inventorysubsidiary, subsidiary, units FROM TransactionLine WHERE transaction = ? AND item = ?'
        + (tx.lineKey ? ' AND uniquekey = ?' : '') + ' ORDER BY uniquekey) WHERE ROWNUM <= 1001', tx.lineKey ? [tx.id, payload.itemId, tx.lineKey] : [tx.id, payload.itemId]);
      if (!found.length) return result;
      result.status = 'ambiguous';
      if (found.length > 1000 || (tx.lineKey && found.length !== 1)) return result;
      var seen = new Set(), chosen = null;
      for (var r of found) {
        var key = id(r.uniquekey), loc = id(r[tx.locationField]);
        if (id(r.item) !== payload.itemId || !key || seen.has(key) || !loc || (tx.lineKey && key !== tx.lineKey) || (chosen && chosen !== loc)) return result;
        seen.add(key); chosen = loc;
      }
      result.status = 'resolved'; result.locationId = chosen; return result;
    } catch (error) {
      if (['timeout', 'context-changed'].includes(classify(error))) throw error;
      return result;
    }
  }
  try {
    // The outer receiver validates the payload before invoking this packaged function.
    // Select the owner itself first; only the existing uniquely correlated Classic frame is eligible.
    if (host.location.href === payload.contentUrl) doc = host;
    else {
      var frames = host.querySelectorAll('iframe#classicIframe');
      if (frames.length !== 1) fail('unavailable');
      frame = frames[0]; doc = frame.contentDocument;
    }
    owner = doc && doc.defaultView; root = doc && doc.documentElement; body = doc && doc.body;
    guard(); loader = owner.require;
    if (typeof loader !== 'function') fail('unavailable');
    runtime = (await load(['N/runtime']))[0]; context = identity(); guard();
    if (command === 'stockInventoryContext') return { status: 'ready', context: context, contentUrl: payload.contentUrl };
    if (!same(context, payload.expectedContext)) fail('context-changed');
    query = (await load(['N/query']))[0]; guard();
    if (!query || typeof query.runSuiteQL !== 'function') fail('unavailable');
    var items = rows('SELECT id, itemid, itemtype, unitstype, stockunit, saleunit, purchaseunit FROM Item WHERE id = ?', [payload.itemId]);
    if (items.length !== 1 || id(items[0].id) !== payload.itemId || !text(items[0].itemid) || !text(items[0].itemtype)
      || !['unitstype', 'stockunit', 'saleunit', 'purchaseunit'].every(function (k) { return Object.prototype.hasOwnProperty.call(items[0], k) && (items[0][k] === null || id(items[0][k])); })) fail('unsupported');
    var item = items[0], units = unitsFor(item);
    var raw = rows('SELECT * FROM (SELECT item, location, BUILTIN.DF(location) AS locationname, quantityonhand, quantityavailable, quantitycommitted, quantityonorder, quantityintransit, quantitybackordered FROM AggregateItemLocation WHERE item = ? ORDER BY location) WHERE ROWNUM <= 1001', [payload.itemId]);
    var names = { available: 'quantityavailable', onHand: 'quantityonhand', committed: 'quantitycommitted', onOrder: 'quantityonorder', inTransit: 'quantityintransit', backOrdered: 'quantitybackordered' };
    var partial = raw.length > 1000 ? 'cap' : null, accepted = [], seen = new Set(), duplicates = new Set();
    // The sentinel still participates in ambiguity detection at the display boundary.
    var allLocations = new Set();
    for (var candidate of raw.slice(0, 1001)) {
      var candidateId = candidate && id(candidate.location);
      if (candidateId && allLocations.has(candidateId)) duplicates.add(candidateId);
      if (candidateId) allLocations.add(candidateId);
    }
    for (var sourceRow of raw.slice(0, 1000)) {
      if (!sourceRow || typeof sourceRow !== 'object') { partial = partial || 'invalid-rows'; continue; }
      var locationId = id(sourceRow.location);
      if (!locationId || id(sourceRow.item) !== payload.itemId) { partial = partial || 'invalid-rows'; continue; }
      if (seen.has(locationId)) { duplicates.add(locationId); partial = partial || 'duplicates'; continue; }
      seen.add(locationId);
      var row = { locationId: locationId, locationName: text(sourceRow.locationname) }, valid = true;
      for (var metric of Object.keys(names)) {
        var value = sourceRow[names[metric]];
        if (value !== null && !(typeof value === 'number' && Number.isFinite(value))) { valid = false; break; }
        row[metric] = value;
      }
      if (!valid) { partial = partial || 'invalid-rows'; continue; }
      accepted.push(row);
    }
    accepted = accepted.filter(function (r) { return !duplicates.has(r.locationId); });
    var location = locationFor(); guard();
    return { status: partial ? 'partial' : accepted.length ? 'complete' : 'empty', contentUrl: payload.contentUrl, itemId: payload.itemId, context: context,
      source: 'AggregateItemLocation', basis: 'base', observedAt: new Date().toISOString(), itemName: item.itemid, itemType: item.itemtype,
      rows: accepted, units: units, partialReason: partial, location: location, transactionType: transactionType() };
  } catch (error) {
    var status = classify(error);
    if (command === 'stockInventoryContext') return { status: status, context: context, contentUrl: payload.contentUrl };
    return { status: status, contentUrl: payload.contentUrl, itemId: payload.itemId, context: context, source: 'AggregateItemLocation', basis: 'base', observedAt: null,
      itemName: null, itemType: null, rows: [], units: null, partialReason: null, transactionType: transactionType(),
      location: { status: payload.transaction ? 'unavailable' : 'not-requested', locationId: null, transaction: payload.transaction || null } };
  }
})
