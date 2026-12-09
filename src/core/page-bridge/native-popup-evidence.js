// Lexically packaged one-shot reader. No native methods/accessors are invoked.
// Reflection on page-owned proxies may execute traps; it is not claimed pure.
(function (payload) {
  var docAttribute = 'data-nsp-native-popup-document';
  var popupAttribute = 'data-nsp-native-popup-evidence';
  var result = { status: 'unavailable', phase: payload.phase, target: payload.target,
    contentUrl: payload.contentUrl, documentToken: payload.documentToken,
    capturedAt: Date.now(), source: 'native-registry-data-descriptors', items: [] };
  function fail(status, message) { result.status = status; result.message = message; if (status === 'unavailable') result.items = []; return result; }
  function data(object, key) {
    var descriptor = Object.getOwnPropertyDescriptor(object, key);
    return descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value') ? descriptor : null;
  }
  try {
    var doc = window.document, targetWindow = window;
    if (payload.target === 'classicIframe') {
      var frames = doc.querySelectorAll('iframe#classicIframe');
      if (frames.length !== 1) return fail('unavailable', 'The embedded document is not unique.');
      var frame = frames[0];
      doc = frame.contentDocument; targetWindow = frame.contentWindow;
      if (!doc || !targetWindow || targetWindow.document !== doc) return fail('unavailable', 'The embedded document is not readable.');
      var childUrl = targetWindow.location.href;
      if (childUrl !== 'about:blank' && new URL(childUrl).origin !== window.location.origin) return fail('unavailable', 'The embedded document is not same-origin.');
      if (childUrl === 'about:blank') {
        var src = frame.getAttribute('src');
        if (src && src !== 'about:blank' && new URL(src, window.location.href).origin !== window.location.origin) return fail('unavailable', 'The blank document has an unverified source.');
      }
    }
    if (targetWindow.location.href !== payload.contentUrl) return fail('unavailable', 'The content URL changed.');
    var root = doc.documentElement;
    var markedDocuments = doc.querySelectorAll('[' + docAttribute + '="' + payload.documentToken + '"]');
    if (!root || root.getAttribute(docAttribute) !== payload.documentToken
      || markedDocuments.length !== 1 || markedDocuments[0] !== root) return fail('unavailable', 'The document evidence is not unique.');
    var registryDescriptor = data(targetWindow, 'dropdowns');
    if (!registryDescriptor || !registryDescriptor.value || typeof registryDescriptor.value !== 'object') return fail('unavailable', 'The native registry has no supported own data descriptor.');
    var registry = registryDescriptor.value;
    var registryKeys = Reflect.ownKeys(registry);
    if (registryKeys.length > 256) return fail('incomplete', 'The native registry exceeds the supported bound.');
    var popups = [], ambiguous = new Set(), incomplete = false;
    for (var index = 0; index < registryKeys.length; index++) {
      var key = registryKeys[index];
      if (Array.isArray(registry) && key === 'length') continue;
      var entry = data(registry, key);
      if (!entry || !entry.value || (typeof entry.value !== 'object' && typeof entry.value !== 'function')) { incomplete = true; continue; }
      var open = data(entry.value, 'bOpen');
      if (!open || typeof open.value !== 'boolean') { incomplete = true; continue; }
      if (!open.value) continue; // A supported closed entry is distinct from unknown.
      var div = data(entry.value, 'div');
      var popup = div && div.value;
      if (!popup || !(popup instanceof targetWindow.HTMLElement) || popup.ownerDocument !== doc || !popup.isConnected) { incomplete = true; continue; }
      if (popups.indexOf(popup) !== -1) { ambiguous.add(popup); incomplete = true; }
      else popups.push(popup);
    }
    popups = popups.filter(function (popup) { return !ambiguous.has(popup); });
    if (popups.length > 64) { popups = popups.slice(0, 64); incomplete = true; }
    if (payload.phase === 'locate') {
      popups.forEach(function (popup) {
        var node = popup, path = [];
        while (node !== root) {
          if (!node.parentElement || path.length >= 128) { incomplete = true; return; }
          var childIndex = Array.prototype.indexOf.call(node.parentElement.children, node);
          if (childIndex < 0 || childIndex > 10000) { incomplete = true; return; }
          path.unshift(childIndex); node = node.parentElement;
        }
        result.items.push({ path: path });
      });
    } else {
      payload.candidates.forEach(function (candidate) {
        var nodes = doc.querySelectorAll('[' + popupAttribute + '="' + candidate.token + '"]');
        if (nodes.length === 1 && popups.indexOf(nodes[0]) !== -1) result.items.push({ token: candidate.token });
        else incomplete = true;
      });
    }
    result.status = incomplete ? 'incomplete' : 'complete';
    if (incomplete) result.message = 'Some native popup identities could not be verified within the supported contract.';
    return result;
  } catch (_error) { return fail('unavailable', 'The native popup evidence is unavailable.'); }
})
