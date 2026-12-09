(function () {
  'use strict';

  var directEnvelope = typeof __NSP_DIRECT_PAGE_WRITE__ !== 'undefined' &&
    __NSP_DIRECT_PAGE_WRITE__ && typeof __NSP_DIRECT_PAGE_WRITE__ === 'object'
    ? __NSP_DIRECT_PAGE_WRITE__
    : null;

  function normalizeValue(value) {
    if (value === null || value === undefined) return '';
    return String(value);
  }

  function safeCall(operation, fallback) {
    try {
      return operation();
    } catch (_error) {
      return fallback;
    }
  }

  function rotateRight(value, bits) {
    return (value >>> bits) | (value << (32 - bits));
  }

  function utf8Bytes(text) {
    var bytes = [];
    var chars = Array.from(normalizeValue(text));
    for (var index = 0; index < chars.length; index += 1) {
      var codePoint = chars[index].codePointAt(0) || 0;
      // TextEncoder replaces isolated UTF-16 surrogates with U+FFFD. Keep the
      // MAIN-world hash byte-for-byte aligned with the extension-side hash.
      if (codePoint >= 0xd800 && codePoint <= 0xdfff) codePoint = 0xfffd;
      if (codePoint < 0x80) {
        bytes.push(codePoint);
      } else if (codePoint < 0x800) {
        bytes.push(0xc0 | (codePoint >>> 6), 0x80 | (codePoint & 0x3f));
      } else if (codePoint < 0x10000) {
        bytes.push(0xe0 | (codePoint >>> 12), 0x80 | ((codePoint >>> 6) & 0x3f), 0x80 | (codePoint & 0x3f));
      } else {
        bytes.push(
          0xf0 | (codePoint >>> 18),
          0x80 | ((codePoint >>> 12) & 0x3f),
          0x80 | ((codePoint >>> 6) & 0x3f),
          0x80 | (codePoint & 0x3f)
        );
      }
    }
    return bytes;
  }

  var SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function sha256Hex(text) {
    var bytes = utf8Bytes(text);
    var bitLength = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var high = Math.floor(bitLength / 0x100000000);
    var low = bitLength >>> 0;
    for (var shift = 24; shift >= 0; shift -= 8) bytes.push((high >>> shift) & 0xff);
    for (shift = 24; shift >= 0; shift -= 8) bytes.push((low >>> shift) & 0xff);

    var hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var words = new Array(64);
    var index;
    for (var offset = 0; offset < bytes.length; offset += 64) {
      for (index = 0; index < 16; index += 1) {
        var base = offset + index * 4;
        words[index] = ((bytes[base] << 24) | (bytes[base + 1] << 16) | (bytes[base + 2] << 8) | bytes[base + 3]) >>> 0;
      }
      for (index = 16; index < 64; index += 1) {
        var w15 = words[index - 15];
        var w2 = words[index - 2];
        var s0 = rotateRight(w15, 7) ^ rotateRight(w15, 18) ^ (w15 >>> 3);
        var s1 = rotateRight(w2, 17) ^ rotateRight(w2, 19) ^ (w2 >>> 10);
        words[index] = (words[index - 16] + s0 + words[index - 7] + s1) >>> 0;
      }

      var a = hash[0];
      var b = hash[1];
      var c = hash[2];
      var d = hash[3];
      var e = hash[4];
      var f = hash[5];
      var g = hash[6];
      var h = hash[7];
      for (index = 0; index < 64; index += 1) {
        s1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
        var ch = (e & f) ^ (~e & g);
        var temp1 = (h + s1 + ch + SHA256_K[index] + words[index]) >>> 0;
        s0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (s0 + maj) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }

      hash[0] = (hash[0] + a) >>> 0;
      hash[1] = (hash[1] + b) >>> 0;
      hash[2] = (hash[2] + c) >>> 0;
      hash[3] = (hash[3] + d) >>> 0;
      hash[4] = (hash[4] + e) >>> 0;
      hash[5] = (hash[5] + f) >>> 0;
      hash[6] = (hash[6] + g) >>> 0;
      hash[7] = (hash[7] + h) >>> 0;
    }
    return hash.map(function (value) { return value.toString(16).padStart(8, '0'); }).join('');
  }

  function hashFileWriteContents(contents) {
    return sha256Hex(contents).slice(0, 16);
  }

  var BULK_MAX_FIELDS_PER_ROW = 100;
  var BULK_MAX_FIELD_VALUE_LENGTH = 10000;

  function isSafeBulkFieldId(fieldId) {
    return /^[A-Za-z_][A-Za-z0-9_]{0,255}$/.test(fieldId) &&
      fieldId !== '__proto__' &&
      fieldId !== 'prototype' &&
      fieldId !== 'constructor';
  }

  function assertBulkSubmitFieldMaps(row) {
    var beforeValues = row && row.beforeValues;
    var afterValues = row && row.afterValues;
    if (
      !beforeValues || typeof beforeValues !== 'object' || Array.isArray(beforeValues) ||
      !afterValues || typeof afterValues !== 'object' || Array.isArray(afterValues)
    ) {
      throw new Error('Bulk submitFields rows require beforeValues and afterValues objects.');
    }
    var beforeFieldIds = Object.keys(beforeValues);
    var afterFieldIds = Object.keys(afterValues);
    if (!beforeFieldIds.length || beforeFieldIds.length > BULK_MAX_FIELDS_PER_ROW) {
      throw new Error('Bulk submitFields rows require between 1 and ' + BULK_MAX_FIELDS_PER_ROW + ' fields.');
    }
    if (afterFieldIds.length !== beforeFieldIds.length) {
      throw new Error('Bulk submitFields beforeValues and afterValues must contain exactly the same field ids.');
    }
    beforeFieldIds.forEach(function (fieldId) {
      if (!isSafeBulkFieldId(fieldId)) {
        throw new Error('Bulk submitFields rows contain an invalid NetSuite field id.');
      }
      if (!Object.prototype.hasOwnProperty.call(afterValues, fieldId)) {
        throw new Error('Bulk submitFields beforeValues and afterValues must contain exactly the same field ids.');
      }
      if (
        typeof beforeValues[fieldId] !== 'string' || beforeValues[fieldId].length > BULK_MAX_FIELD_VALUE_LENGTH ||
        typeof afterValues[fieldId] !== 'string' || afterValues[fieldId].length > BULK_MAX_FIELD_VALUE_LENGTH
      ) {
        throw new Error('Bulk submitFields field values must be strings up to ' + BULK_MAX_FIELD_VALUE_LENGTH + ' characters.');
      }
    });
    afterFieldIds.forEach(function (fieldId) {
      if (
        !isSafeBulkFieldId(fieldId) ||
        !Object.prototype.hasOwnProperty.call(beforeValues, fieldId)
      ) {
        throw new Error('Bulk submitFields beforeValues and afterValues must contain exactly the same valid field ids.');
      }
    });
  }

  function canonicalizeBulkManifestValue(value) {
    if (Array.isArray(value)) return value.map(canonicalizeBulkManifestValue);
    if (!value || typeof value !== 'object') return value;
    var output = Object.create(null);
    Object.keys(value).sort().forEach(function (key) {
      output[key] = canonicalizeBulkManifestValue(value[key]);
    });
    return output;
  }

  function buildCanonicalBulkExecutionManifest(operation) {
    return JSON.stringify({
      artifact: 'netsuite-powertoys-bulk-execution-manifest',
      version: 1,
      kind: operation.kind,
      dryRun: operation.dryRun,
      recordType: operation.recordType,
      rowCount: operation.rows.length,
      rows: canonicalizeBulkManifestValue(operation.rows),
      stopOnError: operation.stopOnError
    }, null, 2);
  }

  function assertBulkOperation(operation) {
    if (typeof operation.recordType !== 'string' || !isSafeBulkFieldId(operation.recordType)) {
      throw new Error('Bulk operation requires a valid NetSuite record type internal id.');
    }
    if (!Array.isArray(operation.rows) || operation.rows.length === 0) throw new Error('Bulk operation has no rows.');
    if (operation.rows.length > 100) throw new Error('Bulk operations are capped at 100 rows per execution.');
    if (typeof operation.dryRun !== 'boolean') throw new Error('Bulk operation dryRun must be a boolean.');
    if (typeof operation.stopOnError !== 'boolean') throw new Error('Bulk operation stopOnError must be a boolean.');
    var recordIds = Object.create(null);
    operation.rows.forEach(function (row) {
      if (!row || typeof row.recordId !== 'string' || !/^[1-9]\d*$/.test(row.recordId)) {
        throw new Error('Bulk rows require a positive NetSuite numeric record id.');
      }
      if (recordIds[row.recordId]) {
        throw new Error('Duplicate record id ' + row.recordId + ' is not allowed in one bulk operation.');
      }
      recordIds[row.recordId] = true;
    });
    if (operation.kind === 'bulkRecordDelete') {
      operation.rows.forEach(function (row) {
        if (!row.markerFieldId || !isSafeBulkFieldId(row.markerFieldId)) {
          throw new Error('Bulk delete rows require a valid marker field id.');
        }
        var markerValue = normalizeValue(row.markerValue);
        if (!markerValue.trim() || markerValue.length > 1024 || /[\u0000-\u001f\u007f]/.test(markerValue)) {
          throw new Error('Bulk delete rows require a non-empty bounded marker value.');
        }
      });
    } else if (operation.kind === 'bulkRecordSubmitFields') {
      operation.rows.forEach(assertBulkSubmitFieldMaps);
    }
    var hasBackupExport = Object.prototype.hasOwnProperty.call(operation, 'backupExport');
    var hasBackupHash = Object.prototype.hasOwnProperty.call(operation, 'backupHash');
    if (!operation.dryRun && (!hasBackupExport || !hasBackupHash)) {
      throw new Error('Non-dry-run Bulk operations require an execution manifest and hash.');
    }
    if (hasBackupExport !== hasBackupHash) {
      throw new Error('Bulk execution manifest and hash must be provided together.');
    }
    if (!hasBackupExport) return;
    if (
      typeof operation.backupExport !== 'string' ||
      !operation.backupExport.length ||
      operation.backupExport.length > 5000000 ||
      typeof operation.backupHash !== 'string' ||
      !/^[a-f0-9]{16}$/i.test(operation.backupHash)
    ) {
      throw new Error('Bulk execution manifest and hash are malformed.');
    }
    var canonicalManifest = buildCanonicalBulkExecutionManifest(operation);
    if (operation.backupExport !== canonicalManifest) {
      throw new Error('Bulk execution manifest did not match the canonical operation payload.');
    }
    if (hashFileWriteContents(canonicalManifest) !== operation.backupHash) {
      throw new Error('Bulk execution manifest hash did not match the submitted execution manifest.');
    }
  }

  function assertFileWriteOperation(operation) {
    if (operation.kind !== 'fileCreate' && !/^[1-9]\d*$/.test(String(operation.fileId || ''))) {
      throw new Error('File id must be a positive NetSuite numeric identifier.');
    }
    if (operation.kind !== 'fileDelete' && !/^-?\d+$/.test(String(operation.folderId || ''))) {
      throw new Error('Folder id must be a NetSuite numeric identifier.');
    }
    if (operation.kind !== 'fileDelete') {
      var actualHash = hashFileWriteContents(operation.contents);
      if (operation.contentHash !== actualHash) {
        throw new Error('File write content hash did not match the submitted contents.');
      }
    }
  }

  function serializeRunnerValue(value) {
    if (value === null || value === undefined) return value;
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map(serializeRunnerValue);
    if (typeof value === 'object') {
      var output = {};
      Object.keys(value).slice(0, 100).forEach(function (key) {
        output[key] = serializeRunnerValue(value[key]);
      });
      return output;
    }
    if (typeof value === 'function') return '[function]';
    return value;
  }

  function previewRunnerValue(value) {
    try {
      var text = typeof value === 'string' ? value : JSON.stringify(serializeRunnerValue(value), null, 2);
      if (text.length <= 4000) return text;
      return text.slice(0, 4000) + '...';
    } catch (_error) {
      return normalizeValue(value).slice(0, 4000);
    }
  }

  function stripSuiteQlCommentsAndLiterals(query) {
    return String(query || '')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/--[^\r\n]*/g, ' ')
      .replace(/'(?:''|[^'])*'/g, "''")
      .replace(/"(?:\"\"|[^"])*"/g, '""');
  }

  function isReadOnlySuiteQl(query) {
    var normalized = String(query || '').trim().replace(/;+\s*$/g, '').toLowerCase();
    if (!normalized) return false;
    var sanitized = stripSuiteQlCommentsAndLiterals(normalized);
    if (sanitized.indexOf(';') >= 0) return false;
    if (/\b(insert|update|delete|merge|upsert|drop|alter|create|truncate|grant|revoke|execute|begin|commit|rollback)\b/i.test(sanitized)) {
      return false;
    }
    return sanitized.indexOf('select ') === 0 || sanitized.indexOf('with ') === 0;
  }

  function detectRunnerApis(source) {
    var text = String(source || '');
    var apis = [];
    [
      ['N/record', /\bN\/record\b|record\.(load|submitFields|create|delete)/i],
      ['N/file', /\bN\/file\b|file\.(load|create|delete)/i],
      ['N/search', /\bN\/search\b|search\.create/i],
      ['N/query', /\bN\/query\b|query\.runSuiteQL/i],
      ['N/https', /\bN\/https\b|https\.(get|post|put|delete)/i],
      ['nlapi', /\bnlapi[A-Z]\w+/],
      ['fetch', /\bfetch\s*\(/],
    ].forEach(function (item) {
      if (item[1].test(text)) apis.push(item[0]);
    });
    return apis;
  }

  function hasMutationApi(source) {
    return /\b(record\.submitFields|record\.create|record\.delete|file\.create|file\.delete|\.save\s*\(|nlapiSubmit\w*|nlapiDelete\w*|nlapiCreate\w*|https\.(post|put|delete)|fetch\s*\()/i.test(String(source || ''));
  }

  function assertRunnerOperation(operation) {
    var actualHash = hashFileWriteContents(normalizeValue(operation.executionType) + '\n' + normalizeValue(operation.source));
    if (operation.codeHash !== actualHash) {
      throw new Error('SuiteRunner code hash did not match the submitted source.');
    }
  }

  function normalizeValuesMap(values) {
    var output = {};
    Object.keys(values || {}).forEach(function (fieldId) {
      if (fieldId) output[fieldId] = normalizeValue(values[fieldId]);
    });
    return output;
  }

  function bulkResult(operation, rows) {
    var successCount = rows.filter(function (row) { return row.status === 'success' || row.status === 'dryRun'; }).length;
    var errorCount = rows.filter(function (row) { return row.status === 'error'; }).length;
    var unknownCount = rows.filter(function (row) { return row.status === 'unknown'; }).length;
    return {
      backupHash: operation.backupHash,
      dryRun: !!operation.dryRun,
      errorCount: errorCount,
      kind: operation.kind,
      recordType: operation.recordType,
      rowCount: Array.isArray(operation.rows) ? operation.rows.length : 0,
      rows: rows,
      stoppedOnError: errorCount > 0 && !!operation.stopOnError && rows.length < operation.rows.length,
      successCount: successCount,
      unknownCount: unknownCount
    };
  }

  function compareBeforeValues(expected, actual) {
    var mismatches = [];
    Object.keys(expected || {}).forEach(function (fieldId) {
      if (normalizeValue(expected[fieldId]) !== normalizeValue(actual[fieldId])) {
        mismatches.push(fieldId);
      }
    });
    return mismatches;
  }

  function isVisibleElement(element) {
    if (!element || !(element instanceof HTMLElement)) return false;
    if (element.hidden || element.getAttribute('aria-hidden') === 'true') return false;
    var style = window.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden';
  }

  function isEnabledControl(element) {
    if (!isVisibleElement(element)) return false;
    if (element.getAttribute('aria-disabled') === 'true') return false;
    if (
      element instanceof HTMLButtonElement ||
      element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement ||
      element instanceof HTMLTextAreaElement
    ) {
      return !element.disabled;
    }
    return true;
  }

  function hasVisibleControl(selector, labelPattern) {
    return Array.prototype.slice.call(document.querySelectorAll(selector)).some(function (element) {
      if (!isEnabledControl(element)) return false;
      if (!labelPattern) return true;
      var value = element instanceof HTMLInputElement ? element.value : '';
      var text = [
        element.textContent || '',
        value,
        element.getAttribute('aria-label') || '',
        element.getAttribute('title') || ''
      ].join(' ');
      return labelPattern.test(text);
    });
  }

  function detectDomNativeCapabilities() {
    var path = '';
    try {
      path = new URL(window.location.href).pathname;
    } catch {}
    return {
      deleteControl: hasVisibleControl('button,input[type="button"],input[type="submit"],a', /\bdelete\b/i),
      editForm: hasVisibleControl('form input:not([type="hidden"]),form textarea,form select'),
      fileCabinetPage: /\/app\/common\/media\//i.test(path),
      fileInput: hasVisibleControl('input[type="file"]'),
      saveControl: hasVisibleControl('button,input[type="button"],input[type="submit"],a', /\b(save|submit|add)\b/i),
      textEditor: hasVisibleControl('textarea,.CodeMirror,.ace_editor,pre[contenteditable="true"],code[contenteditable="true"]')
    };
  }

  function detectSuiteScript1Capabilities() {
    return {
      deleteRecord: typeof window.nlapiDeleteRecord === 'function',
      getRecordId: typeof window.nlapiGetRecordId === 'function',
      getRecordType: typeof window.nlapiGetRecordType === 'function',
      loadRecord: typeof window.nlapiLoadRecord === 'function',
      lookupField: typeof window.nlapiLookupField === 'function',
      submitField: typeof window.nlapiSubmitField === 'function',
      submitRecord: typeof window.nlapiSubmitRecord === 'function'
    };
  }

  var ss2ContextPromise = null;

  function ensureSuiteScript2Context() {
    if (typeof window.require === 'function') return Promise.resolve(window.require);
    if (window.__nspRequire) return Promise.resolve(window.__nspRequire);
    if (ss2ContextPromise) return ss2ContextPromise;

    var fallbackUrls = [];
    if (window.location.search && window.location.search.indexOf('id=') > -1) {
      fallbackUrls.push(window.location.pathname + window.location.search + '&e=T');
    }
    fallbackUrls.push('/app/setup/country.nl?id=AF&e=T');
    fallbackUrls.push('/app/crm/calendar/task.nl?l=T');
    fallbackUrls.push('/app/center/userpreferences.nl');

    ss2ContextPromise = new Promise(function (resolve, reject) {
      var currentIndex = 0;
      var iframe = document.createElement('iframe');
      iframe.style.display = 'none';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.position = 'absolute';
      iframe.style.left = '-9999px';

      function cleanup() {
        if (iframe && iframe.parentNode) iframe.parentNode.removeChild(iframe);
        ss2ContextPromise = null;
      }

      function tryNextUrl() {
        if (currentIndex >= fallbackUrls.length) {
          cleanup();
          reject(new Error('NetSuite require() is not available and all fallback iframes failed.'));
          return;
        }

        var url = fallbackUrls[currentIndex];
        currentIndex++;

        iframe.onload = function () {
          var checks = 0;
          var interval = setInterval(function () {
            try {
              var cw = iframe.contentWindow;
              if (cw && typeof cw.require === 'function') {
                clearInterval(interval);
                window.__nspRequire = cw.require;
                resolve(cw.require);
                return;
              }
            } catch (e) {
              // CORS or access denied
            }
            checks++;
            if (checks > 20) { // wait up to 1 second
              clearInterval(interval);
              tryNextUrl();
            }
          }, 50);
        };

        iframe.onerror = function () {
          tryNextUrl();
        };

        iframe.src = url;
      }

      var container = document.body || document.documentElement;
      if (container) {
        container.appendChild(iframe);
        tryNextUrl();
      } else {
        reject(new Error('Document is not ready for iframe initialization.'));
      }
    });

    return ss2ContextPromise;
  }

  function loadModules(names) {
    return ensureSuiteScript2Context().then(function (req) {
      return new Promise(function (resolve, reject) {
        req(
          names,
          function () {
            resolve(Array.prototype.slice.call(arguments));
          },
          function (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          },
        );
      });
    });
  }

  async function tryLoadModule(name) {
    return (await loadModules([name]))[0];
  }

  function assertSamePage(operation) {
    if (!operation || !operation.url) return;
    var currentUrl = new URL(window.location.href);
    var expectedUrl = new URL(operation.url, window.location.href);
    if (expectedUrl.origin !== currentUrl.origin || expectedUrl.pathname !== currentUrl.pathname) {
      throw new Error('Current page no longer matches the requested field-help mutation.');
    }
  }

  function escapeCssIdentifier(value) {
    var text = normalizeValue(value);
    if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(text);
    return text.replace(/["\\]/g, '\\$&');
  }

  function escapeCssAttribute(value) {
    return normalizeValue(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function findFieldHelpElement(fieldId) {
    var escapedId = escapeCssIdentifier(fieldId);
    var escapedAttr = escapeCssAttribute(fieldId);
    var exactInput = document.querySelector(
      'input[type="hidden"][id^="hddn_' + escapedId + '"], input#' + escapedId + ', select#' + escapedId + ', textarea#' + escapedId + ', input[name="' + escapedAttr + '"], select[name="' + escapedAttr + '"], textarea[name="' + escapedAttr + '"], input#inpt_' + escapedId + ', input[name="inpt_' + escapedAttr + '"]'
    );
    if (exactInput) return exactInput;
    return (
      document.getElementById(fieldId) ||
      document.querySelector('[name="' + escapedAttr + '"], input[id^="hddn_' + escapedId + '"]')
    );
  }

  function findFieldHelpDisplayInput(fieldId) {
    var escapedId = escapeCssIdentifier(fieldId);
    var escapedAttr = escapeCssAttribute('inpt_' + fieldId);
    var exact = document.querySelector(
      'input[name="' + escapedAttr + '"], input#inpt_' + escapedId + ', #' + escapedId + '_fs input[role="combobox"]'
    );
    if (exact) return exact;
    var nodes = document.querySelectorAll('input[id^="inpt_' + escapedId + '"]');
    return nodes[0] || null;
  }

  async function getFieldHelpCurrentRecord(assertCurrent) {
    // Keep Field Help capture and mutation on this exact document. A loader
    // recovered from another form must not displace the visible DOM target.
    if (typeof window.require !== 'function') return null;
    if (typeof window.require.defined === 'function' && !window.require.defined('N/currentRecord')) {
      return null;
    }
    var currentWindowRequire = window.require;
    try {
      var currentRecord = await new Promise(function (resolve) {
        var settled = false;
        var t = setTimeout(function () {
          if (!settled) { settled = true; resolve(null); }
        }, 800);
        try {
          currentWindowRequire(['N/currentRecord'], function (mod) {
            if (!settled) { settled = true; clearTimeout(t); resolve(mod); }
          }, function () {
            if (!settled) { settled = true; clearTimeout(t); resolve(null); }
          });
        } catch (_reqErr) {
          if (!settled) { settled = true; clearTimeout(t); resolve(null); }
        }
      });
      if (assertCurrent) assertCurrent();
      return currentRecord && typeof currentRecord.get === 'function' ? currentRecord.get() : null;
    } catch (_error) {
      return null;
    }
  }

  function readFieldHelpDomValue(fieldId) {
    var element = findFieldHelpElement(fieldId);
    if (element && 'value' in element) return normalizeValue(element.value);
    return normalizeValue(element && element.textContent);
  }

  async function readFieldHelpValue(fieldId, assertCurrent) {
    if (typeof window.nlapiGetFieldValue === 'function') {
      var nativeValue = await Promise.resolve(window.nlapiGetFieldValue(fieldId));
      if (assertCurrent) assertCurrent();
      if (nativeValue === null || typeof nativeValue === 'undefined') throw new Error('Live field value is unavailable. A native effect may already have happened.');
      return normalizeValue(nativeValue);
    }
    var record = await getFieldHelpCurrentRecord(assertCurrent);
    if (assertCurrent) assertCurrent();
    if (record && typeof record.getValue === 'function') {
      var value = await Promise.resolve(record.getValue({ fieldId: fieldId }));
      if (assertCurrent) assertCurrent();
      if (value === null || typeof value === 'undefined') throw new Error('Live field value is unavailable. A native effect may already have happened.');
      return normalizeValue(value);
    }
    if (!findFieldHelpElement(fieldId)) throw new Error('Live field value is unavailable. A native effect may already have happened.');
    return readFieldHelpDomValue(fieldId);
  }

  async function readFieldHelpText(fieldId, assertCurrent) {
    var text = safeCall(function () {
      return typeof window.nlapiGetFieldText === 'function' ? normalizeValue(window.nlapiGetFieldText(fieldId)) : '';
    }, '');
    if (text) return text;
    var record = await getFieldHelpCurrentRecord(assertCurrent);
    if (assertCurrent) assertCurrent();
    if (record && typeof record.getText === 'function') {
      return safeCall(function () {
        return normalizeValue(record.getText({ fieldId: fieldId }));
      }, '');
    }
    var display = findFieldHelpDisplayInput(fieldId);
    if (display && 'value' in display) return normalizeValue(display.value);
    return '';
  }

  function readFieldHelpFlag(fieldId, propertyName, methodName) {
    var field = safeCall(function () {
      return typeof window.nlapiGetField === 'function' ? window.nlapiGetField(fieldId) : null;
    }, null);
    var flag = safeCall(function () {
      var observed = field && typeof field[methodName] === 'function' ? field[methodName]() : field && field[propertyName];
      if (typeof observed === 'boolean') return observed;
      return undefined;
    }, undefined);
    if (typeof flag === 'boolean') return flag;
    var rec = safeCall(function () {
      return typeof window.require === 'function' && typeof window.require.defined === 'function' && window.require.defined('N/currentRecord')
        ? window.require('N/currentRecord').get() : null;
    }, null);
    if (rec && typeof rec.getField === 'function') {
      var fld = safeCall(function () { return rec.getField({ fieldId: fieldId }); }, null);
      var fldFlag = fld && (typeof fld[methodName] === 'function' ? fld[methodName]() : fld[propertyName]);
      if (typeof fldFlag === 'boolean') return fldFlag;
    }
    var elem = findFieldHelpElement(fieldId);
    if (elem) {
      if (propertyName === 'required') {
        if ('required' in elem) return Boolean(elem.required);
        if (elem.getAttribute('aria-required') === 'true') return true;
      }
      if (propertyName === 'disabled') {
        if ('disabled' in elem) return Boolean(elem.disabled);
        if (elem.getAttribute('aria-disabled') === 'true') return true;
      }
    }
    return undefined;
  }

  function dispatchFieldHelpEvents(element) {
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function setFieldHelpDomValue(fieldId, nextValue, nextText, assertCurrent) {
    var escapedId = escapeCssIdentifier(fieldId);
    var escapedAttr = escapeCssAttribute(fieldId);
    var element = findFieldHelpElement(fieldId);
    var hidden = document.querySelector(
      'input[type="hidden"][id^="hddn_' + escapedId + '"], input[type="hidden"][name="' + escapedAttr + '"]',
    );
    var display = findFieldHelpDisplayInput(fieldId);
    var touched = false;
    [element, hidden].forEach(function (target) {
      if (!target) return;
      if (assertCurrent) assertCurrent();
      if (target.tagName === 'SELECT' || 'value' in target) {
        target.value = nextValue;
        dispatchFieldHelpEvents(target);
        touched = true;
      }
    });
    if (display && 'value' in display && nextText) {
      if (assertCurrent) assertCurrent();
      display.value = nextText;
      dispatchFieldHelpEvents(display);
      touched = true;
    }
    return touched;
  }

  function assertFieldHelpOperation(operation) {
    if (!operation.fieldId) throw new Error('Field ID is required.');
    if (operation.kind === 'fieldHelpSetValue') {
      var actualHash = hashFileWriteContents(operation.fieldId + '\n' + normalizeValue(operation.value) + '\n' + normalizeValue(operation.text));
      if (actualHash !== operation.valueHash) {
        throw new Error('Field Help value hash did not match the submitted value.');
      }
    }
  }

  async function runFieldHelpSetValue(operation, assertOwner, markEffect) {
    assertSamePage(operation);
    assertFieldHelpOperation(operation);
    var fieldId = normalizeValue(operation.fieldId).trim();
    var nextValue = normalizeValue(operation.value).trim();
    var nextText = normalizeValue(operation.text).trim();
    var originalRoot = document.documentElement;
    var originalUrl = window.location.href;
    var originalElement = findFieldHelpElement(fieldId);
    var originalDisplay = findFieldHelpDisplayInput(fieldId);
    function assertCurrent() {
      if (assertOwner) assertOwner();
      assertDirectEnvelope(directEnvelope);
      assertSamePage(operation);
      if (window.location.href !== originalUrl || document.documentElement !== originalRoot
        || findFieldHelpElement(fieldId) !== originalElement || findFieldHelpDisplayInput(fieldId) !== originalDisplay
        || originalElement && !originalElement.isConnected || originalDisplay && !originalDisplay.isConnected) {
        throw new Error('Current Field Help control no longer matches the captured target.');
      }
    }
    var beforeValue = await readFieldHelpValue(fieldId, assertCurrent);
    assertCurrent();
    if (typeof operation.beforeValue === 'string' && beforeValue !== operation.beforeValue) {
      throw new Error('Current field value changed before Field Help set.');
    }

    var capabilityPath = '';
    assertCurrent();
    if (typeof window.nlapiSetFieldValue === 'function') {
      if (markEffect) markEffect();
      await Promise.resolve(window.nlapiSetFieldValue(fieldId, nextValue, true, true));
      assertCurrent();
      capabilityPath = 'nlapi';
    } else {
      var record = await getFieldHelpCurrentRecord(assertCurrent);
      assertCurrent();
      if (record && typeof record.setValue === 'function') {
        if (markEffect) markEffect();
        await Promise.resolve(record.setValue({ fieldId: fieldId, value: nextValue, ignoreFieldChange: false }));
        assertCurrent();
        capabilityPath = 'currentRecord';
      } else if (setFieldHelpDomValue(fieldId, nextValue, nextText, function () { assertCurrent(); if (markEffect) markEffect(); })) {
        capabilityPath = 'dom-assisted';
      }
    }
    if (!capabilityPath) throw new Error('No live field setter is available for this page.');

    var value = await readFieldHelpValue(fieldId, assertCurrent);
    assertCurrent();
    if (value !== nextValue) throw new Error('Native field value did not confirm the requested change. A native effect may already have happened.');
    var text = await readFieldHelpText(fieldId, assertCurrent);
    assertCurrent();
    return {
      afterValue: value,
      beforeValue: beforeValue,
      capabilityPath: capabilityPath,
      fieldId: fieldId,
      kind: 'fieldHelpSetValue',
      text: text,
      value: value
    };
  }

  async function runFieldHelpSetMandatory(operation, assertOwner, markEffect) {
    if (assertOwner) assertOwner();
    assertSamePage(operation);
    assertFieldHelpOperation(operation);
    var fieldId = normalizeValue(operation.fieldId).trim();
    var beforeRequired = readFieldHelpFlag(fieldId, 'required', 'isMandatory');
    if (assertOwner) assertOwner();
    if (typeof beforeRequired !== 'boolean') throw new Error('Current mandatory state is unavailable. No write was dispatched.');
    if (typeof operation.beforeRequired === 'boolean' && typeof beforeRequired === 'boolean' && beforeRequired !== operation.beforeRequired) {
      throw new Error('Current mandatory state changed before Field Help set.');
    }
    if (assertOwner) assertOwner();
    if (markEffect) markEffect();
    var appliedPath = 'nlapi';
    if (typeof window.nlapiSetFieldMandatory === 'function') {
      appliedPath = 'nlapi';
      await Promise.resolve(window.nlapiSetFieldMandatory(fieldId, !!operation.required));
    } else {
      var record = await getFieldHelpCurrentRecord(assertOwner);
      if (assertOwner) assertOwner();
      if (record && typeof record.getField === 'function') {
        var fld = record.getField({ fieldId: fieldId });
        if (fld) {
          appliedPath = 'currentRecord';
          fld.isMandatory = !!operation.required;
        }
      }
      if (appliedPath !== 'currentRecord') {
        var domElem = findFieldHelpElement(fieldId);
        if (domElem) {
          appliedPath = 'dom';
          domElem.required = !!operation.required;
          domElem.setAttribute('aria-required', operation.required ? 'true' : 'false');
        } else {
          throw new Error('nlapiSetFieldMandatory is not available on this page.');
        }
      }
    }
    if (assertOwner) assertOwner();
    var required = readFieldHelpFlag(fieldId, 'required', 'isMandatory');
    if (assertOwner) assertOwner();
    if (typeof required !== 'boolean' || required !== operation.required) throw new Error('Native mandatory state did not confirm the requested change. A native effect may already have happened.');
    return {
      beforeRequired: beforeRequired,
      capabilityPath: appliedPath,
      fieldId: fieldId,
      kind: 'fieldHelpSetMandatory',
      required: required
    };
  }

  async function runFieldHelpSetDisabled(operation, assertOwner, markEffect) {
    if (assertOwner) assertOwner();
    assertSamePage(operation);
    assertFieldHelpOperation(operation);
    var fieldId = normalizeValue(operation.fieldId).trim();
    var beforeDisabled = readFieldHelpFlag(fieldId, 'disabled', 'isDisabled');
    if (assertOwner) assertOwner();
    if (typeof beforeDisabled !== 'boolean') throw new Error('Current disabled state is unavailable. No write was dispatched.');
    if (typeof operation.beforeDisabled === 'boolean' && typeof beforeDisabled === 'boolean' && beforeDisabled !== operation.beforeDisabled) {
      throw new Error('Current disabled state changed before Field Help set.');
    }
    if (assertOwner) assertOwner();
    if (markEffect) markEffect();
    var appliedPath = 'nlapi';
    if (typeof window.nlapiSetFieldDisabled === 'function') {
      appliedPath = 'nlapi';
      await Promise.resolve(window.nlapiSetFieldDisabled(fieldId, !!operation.disabled));
    } else {
      var record = await getFieldHelpCurrentRecord(assertOwner);
      if (assertOwner) assertOwner();
      if (record && typeof record.getField === 'function') {
        var fld = record.getField({ fieldId: fieldId });
        if (fld) {
          appliedPath = 'currentRecord';
          fld.isDisabled = !!operation.disabled;
        }
      }
      if (appliedPath !== 'currentRecord') {
        var domElem = findFieldHelpElement(fieldId);
        if (domElem) {
          appliedPath = 'dom';
          domElem.disabled = !!operation.disabled;
          domElem.setAttribute('aria-disabled', operation.disabled ? 'true' : 'false');
        } else {
          throw new Error('nlapiSetFieldDisabled is not available on this page.');
        }
      }
    }
    if (assertOwner) assertOwner();
    var disabled = readFieldHelpFlag(fieldId, 'disabled', 'isDisabled');
    if (assertOwner) assertOwner();
    if (typeof disabled !== 'boolean' || disabled !== operation.disabled) throw new Error('Native disabled state did not confirm the requested change. A native effect may already have happened.');
    return {
      beforeDisabled: beforeDisabled,
      capabilityPath: appliedPath,
      disabled: disabled,
      fieldId: fieldId,
      kind: 'fieldHelpSetDisabled'
    };
  }

  async function detectCapabilities(includeModuleLoad) {
    var domNative = detectDomNativeCapabilities();
    var suiteScript1 = detectSuiteScript1Capabilities();
    var suiteScript2 = {
      errors: {},
      hasRequire: typeof require === 'function' || typeof window.__nspRequire === 'function',
      modules: {}
    };

    if (includeModuleLoad && suiteScript2.hasRequire) {
      for (var i = 0; i < ['N/currentRecord', 'N/file', 'N/query', 'N/record'].length; i += 1) {
        var name = ['N/currentRecord', 'N/file', 'N/query', 'N/record'][i];
        try {
          await tryLoadModule(name);
          if (name === 'N/currentRecord') suiteScript2.modules.currentRecord = true;
          if (name === 'N/file') suiteScript2.modules.file = true;
          if (name === 'N/query') suiteScript2.modules.query = true;
          if (name === 'N/record') suiteScript2.modules.record = true;
        } catch (error) {
          suiteScript2.errors[name] = error && error.message ? error.message : String(error);
        }
      }
    }

    var hasRecord1 = suiteScript1.getRecordId &&
      suiteScript1.getRecordType &&
      (suiteScript1.submitField || (suiteScript1.loadRecord && suiteScript1.submitRecord));
    return {
      domNative: domNative,
      recommendedFilePath: suiteScript2.modules.file
        ? '2.x'
        : domNative.fileCabinetPage && (domNative.fileInput || domNative.textEditor) && domNative.saveControl
          ? 'dom-assisted'
          : 'none',
      recommendedRecordPath: suiteScript2.modules.record
        ? '2.x'
        : hasRecord1
          ? '1.0'
          : domNative.saveControl
            ? 'dom-assisted'
            : 'none',
      suiteScript1: suiteScript1,
      suiteScript2: suiteScript2
    };
  }

  function assertDirectEnvelope(envelope) {
    if (!envelope || envelope.source !== 'netsuite-powertoys-background') {
      throw new Error('Page operation source is invalid.');
    }
    if (!/^nsp_write_[a-z0-9_]+$/i.test(normalizeValue(envelope.correlationId))) {
      throw new Error('Page operation correlation id is invalid.');
    }
    if (!envelope.expiresAt || Date.now() > Number(envelope.expiresAt)) {
      throw new Error('Page operation expired before execution.');
    }
    var currentUrl = new URL(window.location.href);
    var expectedUrl = new URL(envelope.pageUrl, currentUrl.href);
    if (expectedUrl.origin !== currentUrl.origin || expectedUrl.pathname !== currentUrl.pathname || expectedUrl.search !== currentUrl.search) {
      throw new Error('Page operation target no longer matches the current NetSuite page.');
    }
  }

  function assertCurrentRecord(operation) {
    var currentUrl = new URL(window.location.href);
    var expectedUrl = operation.url ? new URL(operation.url, window.location.href) : currentUrl;
    if (expectedUrl.origin !== currentUrl.origin || expectedUrl.pathname !== currentUrl.pathname) {
      throw new Error('Current page no longer matches the requested record URL.');
    }

    var currentId = currentUrl.searchParams.get('id') || '';
    if (operation.recordId && currentId && String(operation.recordId) !== currentId) {
      throw new Error('Current record id no longer matches the requested mutation.');
    }

    if (typeof window.nlapiGetRecordId === 'function') {
      var pageRecordId = normalizeValue(window.nlapiGetRecordId());
      if (operation.recordId && pageRecordId && pageRecordId !== String(operation.recordId)) {
        throw new Error('SuiteScript record id no longer matches the requested mutation.');
      }
    }

    if (typeof window.nlapiGetRecordType === 'function') {
      var pageRecordType = normalizeValue(window.nlapiGetRecordType());
      if (operation.recordType && pageRecordType && pageRecordType !== String(operation.recordType)) {
        throw new Error('SuiteScript record type no longer matches the requested mutation.');
      }
    }
  }

  function readBodyField(operation) {
    if (typeof window.nlapiLookupField === 'function') {
      return normalizeValue(window.nlapiLookupField(operation.recordType, operation.recordId, operation.fieldId));
    }

    if (typeof window.nlapiLoadRecord === 'function') {
      var record = window.nlapiLoadRecord(operation.recordType, operation.recordId);
      if (record && typeof record.getFieldValue === 'function') {
        return normalizeValue(record.getFieldValue(operation.fieldId));
      }
    }

    throw new Error('No read API is available to verify the current field value.');
  }

  function readBodyField2(recordModule, operation) {
    if (!recordModule || typeof recordModule.load !== 'function') {
      throw new Error('N/record.load is not available to verify the current field value.');
    }
    var record = recordModule.load({
      id: operation.recordId,
      isDynamic: false,
      type: operation.recordType
    });
    if (!record || typeof record.getValue !== 'function') {
      throw new Error('N/record loaded record does not expose getValue.');
    }
    return normalizeValue(record.getValue({ fieldId: operation.fieldId }));
  }

  async function runBodyField2(operation) {
    var recordModule = await tryLoadModule('N/record');
    if (!recordModule || typeof recordModule.submitFields !== 'function') {
      throw new Error('N/record.submitFields is not available on this page.');
    }

    var before = readBodyField2(recordModule, operation);
    if (before !== normalizeValue(operation.beforeValue)) {
      throw new Error('Current field value changed before submit.');
    }

    var values = {};
    values[operation.fieldId] = normalizeValue(operation.afterValue);
    recordModule.submitFields({
      id: operation.recordId,
      options: {
        enableSourcing: false,
        ignoreMandatoryFields: true
      },
      type: operation.recordType,
      values: values
    });
    return {
      afterValue: normalizeValue(operation.afterValue),
      beforeValue: before,
      capabilityPath: '2.x',
      fieldId: operation.fieldId,
      kind: 'bodyField',
      recordId: operation.recordId,
      recordType: operation.recordType
    };
  }

  function runBodyField1(operation) {
    if (typeof window.nlapiSubmitField !== 'function') {
      throw new Error('nlapiSubmitField is not available on this page.');
    }

    var before = readBodyField(operation);
    if (before !== normalizeValue(operation.beforeValue)) {
      throw new Error('Current field value changed before submit.');
    }

    window.nlapiSubmitField(operation.recordType, operation.recordId, operation.fieldId, normalizeValue(operation.afterValue), false);
    return {
      afterValue: normalizeValue(operation.afterValue),
      beforeValue: before,
      capabilityPath: '1.0',
      fieldId: operation.fieldId,
      kind: 'bodyField',
      recordId: operation.recordId,
      recordType: operation.recordType
    };
  }

  async function runSublistField2(operation) {
    var recordModule = await tryLoadModule('N/record');
    if (!recordModule || typeof recordModule.load !== 'function') {
      throw new Error('N/record.load is not available on this page.');
    }

    var record = recordModule.load({
      id: operation.recordId,
      isDynamic: false,
      type: operation.recordType
    });
    if (!record || typeof record.getSublistValue !== 'function' || typeof record.setSublistValue !== 'function' || typeof record.save !== 'function') {
      throw new Error('N/record loaded record does not expose editable sublist APIs.');
    }

    var line = Number(operation.line);
    if (!Number.isFinite(line) || line < 0) throw new Error('Invalid sublist line index.');
    line = Math.floor(line);
    var before = normalizeValue(record.getSublistValue({
      fieldId: operation.fieldId,
      line: line,
      sublistId: operation.sublistId
    }));
    if (before !== normalizeValue(operation.beforeValue)) {
      throw new Error('Current sublist value changed before submit.');
    }

    record.setSublistValue({
      fieldId: operation.fieldId,
      line: line,
      sublistId: operation.sublistId,
      value: normalizeValue(operation.afterValue)
    });
    var submittedId = record.save({
      enableSourcing: false,
      ignoreMandatoryFields: true
    });
    return {
      afterValue: normalizeValue(operation.afterValue),
      beforeValue: before,
      capabilityPath: '2.x',
      fieldId: operation.fieldId,
      kind: 'sublistField',
      line: line,
      recordId: operation.recordId,
      recordType: operation.recordType,
      submittedId: normalizeValue(submittedId),
      sublistId: operation.sublistId
    };
  }

  function runSublistField1(operation) {
    if (typeof window.nlapiLoadRecord !== 'function') {
      throw new Error('nlapiLoadRecord is not available on this page.');
    }
    if (typeof window.nlapiSubmitRecord !== 'function') {
      throw new Error('nlapiSubmitRecord is not available on this page.');
    }

    var record = window.nlapiLoadRecord(operation.recordType, operation.recordId);
    if (!record || typeof record.getLineItemValue !== 'function' || typeof record.setLineItemValue !== 'function') {
      throw new Error('Loaded record does not expose editable sublist APIs.');
    }

    var line = Number(operation.line);
    if (!Number.isFinite(line) || line < 0) throw new Error('Invalid sublist line index.');
    var lineOneBased = Math.floor(line) + 1;
    if (typeof record.getLineItemCount === 'function') {
      var lineCount = Number(record.getLineItemCount(operation.sublistId));
      if (Number.isFinite(lineCount) && lineOneBased > lineCount) {
        throw new Error('Sublist line is outside the current record range.');
      }
    }

    var before = normalizeValue(record.getLineItemValue(operation.sublistId, operation.fieldId, lineOneBased));
    if (before !== normalizeValue(operation.beforeValue)) {
      throw new Error('Current sublist value changed before submit.');
    }

    record.setLineItemValue(operation.sublistId, operation.fieldId, lineOneBased, normalizeValue(operation.afterValue));
    var submittedId = window.nlapiSubmitRecord(record, false, true);
    return {
      afterValue: normalizeValue(operation.afterValue),
      beforeValue: before,
      capabilityPath: '1.0',
      fieldId: operation.fieldId,
      kind: 'sublistField',
      line: line,
      recordId: operation.recordId,
      recordType: operation.recordType,
      submittedId: normalizeValue(submittedId),
      sublistId: operation.sublistId
    };
  }

  async function runRecordDelete2(operation) {
    var recordModule = await tryLoadModule('N/record');
    if (!recordModule || typeof recordModule.delete !== 'function') {
      throw new Error('N/record delete APIs are not available on this page.');
    }

    assertCurrentRecord(operation);
    recordModule.delete({
      id: operation.recordId,
      type: operation.recordType
    });
    return {
      afterValue: '',
      beforeValue: '',
      capabilityPath: '2.x',
      fieldId: '',
      kind: 'recordDelete',
      recordId: operation.recordId,
      recordType: operation.recordType
    };
  }

  function runRecordDelete1(operation) {
    if (typeof window.nlapiDeleteRecord !== 'function') {
      throw new Error('nlapiDeleteRecord is not available on this page.');
    }

    assertCurrentRecord(operation);
    window.nlapiDeleteRecord(operation.recordType, operation.recordId);
    return {
      afterValue: '',
      beforeValue: '',
      capabilityPath: '1.0',
      fieldId: '',
      kind: 'recordDelete',
      recordId: operation.recordId,
      recordType: operation.recordType
    };
  }

  function resolveFileType(fileModule, typeName) {
    if (typeName === 'JAVASCRIPT') return fileModule.Type && fileModule.Type.JAVASCRIPT ? fileModule.Type.JAVASCRIPT : 'JAVASCRIPT';
    return fileModule.Type && fileModule.Type.PLAINTEXT ? fileModule.Type.PLAINTEXT : 'PLAINTEXT';
  }

  async function loadFileModule() {
    try {
      return (await loadModules(['N/file']))[0];
    } catch (error) {
      var message = error instanceof Error ? error.message : String(error);
      var domNative = detectDomNativeCapabilities();
      var prefix = domNative.fileCabinetPage && (domNative.fileInput || domNative.textEditor) && domNative.saveControl
        ? 'requires-ui-assisted-target'
        : 'blocked-no-client-api';
      throw new Error(prefix + ': NetSuite N/file is not available in this client context: ' + message);
    }
  }

  function assertFileOperation(operation) {
    assertFileWriteOperation(operation);
    if (operation.kind !== 'fileDelete' && !operation.folderId) {
      throw new Error('Folder id is required for file writes.');
    }
    if ((operation.kind === 'fileUpdate' || operation.kind === 'fileDelete') && !operation.fileId) {
      throw new Error('File id is required for this file operation.');
    }
    if (operation.kind !== 'fileDelete' && (!operation.fileName || /[\\/\u0000-\u001f\u007f]/.test(operation.fileName))) {
      throw new Error('File name is invalid.');
    }
  }

  async function runFileCreate(operation) {
    assertFileOperation(operation);
    var fileModule = await loadFileModule();
    var fileObject = fileModule.create({
      contents: operation.contents,
      fileType: resolveFileType(fileModule, operation.fileType),
      folder: operation.folderId,
      name: operation.fileName
    });
    var fileId;
    try {
      fileId = normalizeValue(fileObject.save());
    } catch (_saveError) {
      return {
        capabilityPath: '2.x',
        cleanup: {
          guidance: 'NetSuite save threw after invocation, so the file may already exist. Do not retry. Verify the target folder and identify the created file before any further write.',
          step: 'verify-created-file'
        },
        fileName: operation.fileName,
        folderId: operation.folderId,
        kind: 'fileCreate',
        outcome: 'unknown'
      };
    }
    if (!/^[1-9]\d*$/.test(fileId)) {
      return {
        capabilityPath: '2.x',
        cleanup: {
          guidance: 'NetSuite may have created the file, but did not return a valid internal id. Do not retry. Verify the target folder and identify the created file before any further write.',
          step: 'verify-created-file'
        },
        fileName: operation.fileName,
        folderId: operation.folderId,
        kind: 'fileCreate',
        outcome: 'unknown'
      };
    }
    return {
      capabilityPath: '2.x',
      fileId: fileId,
      fileName: operation.fileName,
      folderId: operation.folderId,
      kind: 'fileCreate',
    };
  }

  async function runFileUpdate(operation) {
    assertFileOperation(operation);
    var fileModule = await loadFileModule();
    var existing = fileModule.load({ id: operation.fileId });
    var replacement = fileModule.create({
      contents: operation.contents,
      fileType: resolveFileType(fileModule, operation.fileType),
      folder: operation.folderId,
      name: operation.fileName
    });
    var nextId;
    try {
      nextId = normalizeValue(replacement.save());
    } catch (_saveError) {
      return {
        capabilityPath: '2.x',
        cleanup: {
          guidance: 'NetSuite replacement save threw after invocation, so a replacement may already exist. The original was not deleted. Do not retry. Verify the target folder before any further write.',
          originalFileId: operation.fileId,
          step: 'verify-created-file'
        },
        fileName: operation.fileName,
        folderId: operation.folderId,
        kind: 'fileUpdate',
        outcome: 'unknown'
      };
    }
    if (!/^[1-9]\d*$/.test(nextId)) {
      return {
        capabilityPath: '2.x',
        cleanup: {
          guidance: 'NetSuite may have created the replacement, but did not return a valid internal id. The original was not deleted. Do not retry. Verify the target folder before any further write.',
          originalFileId: operation.fileId,
          step: 'verify-created-file'
        },
        fileName: operation.fileName,
        folderId: operation.folderId,
        kind: 'fileUpdate',
        outcome: 'unknown'
      };
    }
    if (nextId === operation.fileId) {
      return {
        capabilityPath: '2.x',
        cleanup: {
          guidance: 'NetSuite returned the original file id for the replacement save. Replacement semantics are unknown, so the original was not deleted. Do not retry. Verify the file contents in File Cabinet first.',
          originalFileId: operation.fileId,
          step: 'verify-created-file'
        },
        fileName: operation.fileName,
        folderId: operation.folderId,
        kind: 'fileUpdate',
        outcome: 'unknown'
      };
    }
    try {
      fileModule.delete({ id: operation.fileId });
    } catch (_deleteError) {
      return {
        capabilityPath: '2.x',
        cleanup: {
          createdFileId: nextId,
          guidance: 'The replacement file ' + nextId + ' exists, but deletion of original file ' + operation.fileId + ' threw after invocation. Do not retry. Verify the original id in File Cabinet; delete it explicitly only if it is still present.',
          originalFileId: operation.fileId,
          step: 'verify-original-file'
        },
        fileId: nextId,
        fileName: operation.fileName,
        folderId: operation.folderId,
        kind: 'fileUpdate',
        outcome: 'unknown',
        replacedFileId: operation.fileId
      };
    }
    return {
      capabilityPath: '2.x',
      fileId: nextId,
      fileName: operation.fileName,
      folderId: operation.folderId,
      kind: 'fileUpdate',
      outcome: 'success',
      replacedFileId: operation.fileId
    };
  }

  async function runFileDelete(operation) {
    assertFileOperation(operation);
    var fileModule = await loadFileModule();
    var existing = fileModule.load({ id: operation.fileId });
    var existingName = normalizeValue(existing && existing.name);
    var existingFolder = normalizeValue(existing && existing.folder);
    if (!existingName || existingName.length > 255 || /[\\/\u0000-\u001f\u007f]/.test(existingName)) {
      throw new Error('The existing file name could not be safely snapshotted before deletion.');
    }
    if (!/^-?\d+$/.test(existingFolder)) {
      throw new Error('The existing file folder could not be safely snapshotted before deletion.');
    }
    try {
      fileModule.delete({ id: operation.fileId });
    } catch (_deleteError) {
      return {
        capabilityPath: '2.x',
        cleanup: {
          guidance: 'The native delete call threw after invocation, so the file may already be deleted. Do not retry. Refresh File Cabinet and verify the file id first.',
          step: 'verify-deleted-file'
        },
        fileId: operation.fileId,
        fileName: existingName,
        folderId: existingFolder,
        kind: 'fileDelete',
        outcome: 'unknown'
      };
    }
    return {
      capabilityPath: '2.x',
      fileId: operation.fileId,
      fileName: existingName,
      folderId: existingFolder,
      kind: 'fileDelete',
    };
  }

  async function runBulkSubmitFields2(operation) {
    assertBulkOperation(operation);
    var recordModule = await tryLoadModule('N/record');
    if (!recordModule || typeof recordModule.load !== 'function' || typeof recordModule.submitFields !== 'function') {
      throw new Error('N/record bulk submitFields APIs are not available on this page.');
    }
    var rows = [];
    for (var index = 0; index < operation.rows.length; index += 1) {
      var row = operation.rows[index];
      var invocationStarted = false;
      try {
        var record = recordModule.load({
          id: row.recordId,
          isDynamic: false,
          type: operation.recordType
        });
        if (!record || typeof record.getValue !== 'function') {
          throw new Error('N/record loaded record does not expose getValue.');
        }
        var beforeValues = {};
        Object.keys(row.beforeValues || {}).forEach(function (fieldId) {
          beforeValues[fieldId] = normalizeValue(record.getValue({ fieldId: fieldId }));
        });
        var mismatches = compareBeforeValues(row.beforeValues, beforeValues);
        if (mismatches.length) {
          throw new Error('Current field value changed before bulk submitFields: ' + mismatches.join(', '));
        }
        var afterValues = normalizeValuesMap(row.afterValues);
        if (!operation.dryRun) {
          invocationStarted = true;
          recordModule.submitFields({
            id: row.recordId,
            options: {
              enableSourcing: false,
              ignoreMandatoryFields: true
            },
            type: operation.recordType,
            values: afterValues
          });
        }
        rows.push({
          afterValues: afterValues,
          beforeValues: beforeValues,
          capabilityPath: '2.x',
          recordId: row.recordId,
          status: operation.dryRun ? 'dryRun' : 'success'
        });
      } catch (error) {
        if (invocationStarted) {
          rows.push({
            afterValues: normalizeValuesMap(row.afterValues),
            beforeValues: normalizeValuesMap(row.beforeValues),
            capabilityPath: '2.x',
            recordId: row.recordId,
            status: 'unknown'
          });
          break;
        }
        rows.push({
          afterValues: normalizeValuesMap(row.afterValues),
          beforeValues: normalizeValuesMap(row.beforeValues),
          capabilityPath: '2.x',
          error: error && error.message ? error.message : String(error),
          recordId: row.recordId,
          status: 'error'
        });
        if (operation.stopOnError) break;
      }
    }
    return bulkResult(operation, rows);
  }

  function runBulkSubmitFields1(operation) {
    assertBulkOperation(operation);
    if (typeof window.nlapiLookupField !== 'function' || typeof window.nlapiSubmitField !== 'function') {
      throw new Error('SuiteScript 1.0 bulk submitField APIs are not available on this page.');
    }
    var rows = [];
    for (var index = 0; index < operation.rows.length; index += 1) {
      var row = operation.rows[index];
      var invocationStarted = false;
      try {
        var fieldIds = Object.keys(row.beforeValues || {});
        var beforeValues = {};
        fieldIds.forEach(function (fieldId) {
          beforeValues[fieldId] = normalizeValue(window.nlapiLookupField(operation.recordType, row.recordId, fieldId));
        });
        var mismatches = compareBeforeValues(row.beforeValues, beforeValues);
        if (mismatches.length) {
          throw new Error('Current field value changed before bulk submitFields: ' + mismatches.join(', '));
        }
        var afterValues = normalizeValuesMap(row.afterValues);
        if (!operation.dryRun) {
          var afterFieldIds = Object.keys(afterValues);
          invocationStarted = true;
          window.nlapiSubmitField(
            operation.recordType,
            row.recordId,
            afterFieldIds,
            afterFieldIds.map(function (fieldId) { return afterValues[fieldId]; }),
            false
          );
        }
        rows.push({
          afterValues: afterValues,
          beforeValues: beforeValues,
          capabilityPath: '1.0',
          recordId: row.recordId,
          status: operation.dryRun ? 'dryRun' : 'success'
        });
      } catch (error) {
        if (invocationStarted) {
          rows.push({
            afterValues: normalizeValuesMap(row.afterValues),
            beforeValues: normalizeValuesMap(row.beforeValues),
            capabilityPath: '1.0',
            recordId: row.recordId,
            status: 'unknown'
          });
          break;
        }
        rows.push({
          afterValues: normalizeValuesMap(row.afterValues),
          beforeValues: normalizeValuesMap(row.beforeValues),
          capabilityPath: '1.0',
          error: error && error.message ? error.message : String(error),
          recordId: row.recordId,
          status: 'error'
        });
        if (operation.stopOnError) break;
      }
    }
    return bulkResult(operation, rows);
  }

  async function runBulkDelete2(operation) {
    assertBulkOperation(operation);
    var recordModule = await tryLoadModule('N/record');
    if (!recordModule || typeof recordModule.load !== 'function' || typeof recordModule.delete !== 'function') {
      throw new Error('N/record load and delete APIs are not available on this page.');
    }
    var rows = [];
    for (var index = 0; index < operation.rows.length; index += 1) {
      var row = operation.rows[index];
      var invocationStarted = false;
      try {
        var markerFieldId = row.markerFieldId || '';
        var markerValue = normalizeValue(row.markerValue);
        var loaded = recordModule.load({ id: row.recordId, type: operation.recordType });
        if (!loaded || typeof loaded.getValue !== 'function') {
          throw new Error('N/record could not read the marker field before bulk delete.');
        }
        var observedMarkerValue = normalizeValue(loaded.getValue({ fieldId: markerFieldId }));
        if (observedMarkerValue !== markerValue) {
          throw new Error('Bulk delete marker mismatch for ' + markerFieldId + '.');
        }
        if (!operation.dryRun) {
          var finalLoaded = recordModule.load({ id: row.recordId, type: operation.recordType });
          if (!finalLoaded || typeof finalLoaded.getValue !== 'function') {
            throw new Error('N/record could not re-read the marker field immediately before bulk delete.');
          }
          var finalMarkerValue = normalizeValue(finalLoaded.getValue({ fieldId: markerFieldId }));
          if (finalMarkerValue !== markerValue) {
            throw new Error('Bulk delete marker changed immediately before deletion for ' + markerFieldId + '.');
          }
          invocationStarted = true;
          recordModule.delete({
            id: row.recordId,
            type: operation.recordType
          });
        }
        rows.push({
          capabilityPath: '2.x',
          markerFieldId: markerFieldId,
          markerValue: markerValue,
          recordId: row.recordId,
          status: operation.dryRun ? 'dryRun' : 'success'
        });
      } catch (error) {
        if (invocationStarted) {
          rows.push({
            capabilityPath: '2.x',
            markerFieldId: row.markerFieldId || 'memo',
            markerValue: normalizeValue(row.markerValue),
            recordId: row.recordId,
            status: 'unknown'
          });
          break;
        }
        rows.push({
          capabilityPath: '2.x',
          error: error && error.message ? error.message : String(error),
          markerFieldId: row.markerFieldId || 'memo',
          markerValue: normalizeValue(row.markerValue),
          recordId: row.recordId,
          status: 'error'
        });
        if (operation.stopOnError) break;
      }
    }
    return bulkResult(operation, rows);
  }

  function runBulkDelete1(operation) {
    assertBulkOperation(operation);
    if (typeof window.nlapiLookupField !== 'function' || typeof window.nlapiDeleteRecord !== 'function') {
      throw new Error('nlapiLookupField and nlapiDeleteRecord are not available on this page.');
    }
    var rows = [];
    for (var index = 0; index < operation.rows.length; index += 1) {
      var row = operation.rows[index];
      var invocationStarted = false;
      try {
        var markerFieldId = row.markerFieldId || '';
        var markerValue = normalizeValue(row.markerValue);
        var observedMarkerValue = normalizeValue(window.nlapiLookupField(
          operation.recordType,
          row.recordId,
          markerFieldId
        ));
        if (observedMarkerValue !== markerValue) {
          throw new Error('Bulk delete marker mismatch for ' + markerFieldId + '.');
        }
        if (!operation.dryRun) {
          var finalMarkerValue = normalizeValue(window.nlapiLookupField(
            operation.recordType,
            row.recordId,
            markerFieldId
          ));
          if (finalMarkerValue !== markerValue) {
            throw new Error('Bulk delete marker changed immediately before deletion for ' + markerFieldId + '.');
          }
          invocationStarted = true;
          window.nlapiDeleteRecord(operation.recordType, row.recordId);
        }
        rows.push({
          capabilityPath: '1.0',
          markerFieldId: markerFieldId,
          markerValue: markerValue,
          recordId: row.recordId,
          status: operation.dryRun ? 'dryRun' : 'success'
        });
      } catch (error) {
        if (invocationStarted) {
          rows.push({
            capabilityPath: '1.0',
            markerFieldId: row.markerFieldId || 'memo',
            markerValue: normalizeValue(row.markerValue),
            recordId: row.recordId,
            status: 'unknown'
          });
          break;
        }
        rows.push({
          capabilityPath: '1.0',
          error: error && error.message ? error.message : String(error),
          markerFieldId: row.markerFieldId || 'memo',
          markerValue: normalizeValue(row.markerValue),
          recordId: row.recordId,
          status: 'error'
        });
        if (operation.stopOnError) break;
      }
    }
    return bulkResult(operation, rows);
  }

  async function runBulkOperationWithFallback(operation) {
    var suiteScript2Error = null;
    try {
      if (operation.kind === 'bulkRecordSubmitFields') return await runBulkSubmitFields2(operation);
      if (operation.kind === 'bulkRecordDelete') return await runBulkDelete2(operation);
    } catch (error) {
      suiteScript2Error = error && error.message ? error.message : String(error);
    }

    try {
      if (operation.kind === 'bulkRecordSubmitFields') return runBulkSubmitFields1(operation);
      if (operation.kind === 'bulkRecordDelete') return runBulkDelete1(operation);
    } catch (error) {
      var suiteScript1Error = error && error.message ? error.message : String(error);
      throw new Error('No bulk record capability succeeded. 2.x: ' + (suiteScript2Error || 'not attempted') + ' 1.0: ' + suiteScript1Error);
    }

    throw new Error('Unsupported bulk operation.');
  }

  async function runRecordOperationWithFallback(operation) {
    assertCurrentRecord(operation);
    var suiteScript2Error = null;
    try {
      if (operation.kind === 'bodyField') return await runBodyField2(operation);
      if (operation.kind === 'sublistField') return await runSublistField2(operation);
      if (operation.kind === 'recordDelete') return await runRecordDelete2(operation);
    } catch (error) {
      suiteScript2Error = error && error.message ? error.message : String(error);
    }

    try {
      if (operation.kind === 'bodyField') return runBodyField1(operation);
      if (operation.kind === 'sublistField') return runSublistField1(operation);
      if (operation.kind === 'recordDelete') return runRecordDelete1(operation);
    } catch (error) {
      var suiteScript1Error = error && error.message ? error.message : String(error);
      throw new Error('No standalone record write capability succeeded. 2.x: ' + (suiteScript2Error || 'not attempted') + ' 1.0: ' + suiteScript1Error);
    }

    throw new Error('Unsupported record write operation.');
  }

  async function runSuiteRunnerSuiteQl(operation, detectedApis, startedAt, mutationDetected) {
    if (!isReadOnlySuiteQl(operation.source)) {
      throw new Error('SuiteRunner SuiteQL supports NetSuite read-only SELECT/WITH statements only.');
    }
    var queryModule = null;
    try {
      queryModule = await tryLoadModule('N/query');
    } catch (_e) {
      // RequireJS is not available on this page (e.g. dashboards)
    }
    var rows = [];
    var columns = [];
    if (queryModule && typeof queryModule.runSuiteQL === 'function') {
      var resultSet = queryModule.runSuiteQL({ query: String(operation.source || '') });
      rows = resultSet && resultSet.asMappedResults ? resultSet.asMappedResults() : [];
      columns = rows[0] ? Object.keys(rows[0]) : [];
    } else {
      var response = await fetch('/services/rest/query/v1/suiteql', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Prefer': 'transient'
        },
        body: JSON.stringify({ q: String(operation.source || '') })
      });
      if (!response.ok) {
        var errText = await response.text().catch(function () { return ''; });
        throw new Error('SuiteQL HTTP ' + response.status + ': ' + (errText || response.statusText));
      }
      var json = await response.json();
      rows = (json && Array.isArray(json.items)) ? json.items : [];
      columns = rows[0] ? Object.keys(rows[0]) : [];
    }
    return {
      codeHash: operation.codeHash,
      columns: columns,
      detectedApis: detectedApis.indexOf('N/query') >= 0 ? detectedApis : detectedApis.concat(['N/query']),
      elapsedMs: Date.now() - startedAt,
      executionType: operation.executionType,
      kind: 'suiteRunner',
      mutationDetected: mutationDetected,
      resultPreview: previewRunnerValue(rows),
      rows: rows
    };
  }

  async function runSuiteRunnerScript(operation, detectedApis, startedAt, mutationDetected) {
    var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    var source = String(operation.source || '');
    var req = typeof window.require === 'function' ? window.require : (window.__nspRequire || undefined);
    if (!req && operation.executionType === 'suitescript2' && /\brequire\b/.test(source)) {
      try {
        req = await ensureSuiteScript2Context();
      } catch (_e) {
        // Fallback iframe loading failed
      }
    }
    if (operation.executionType === 'suitescript2' && typeof req !== 'function' && /\brequire\b/.test(source)) {
      throw new Error('NetSuite require() is not available on this page (dashboards/home do not load SuiteScript 2.x and fallback iframe initialization failed). Please run this snippet on a record or transaction page, or use SuiteQL.');
    }
    if (req && typeof window.require !== 'function') {
      try { window.require = req; } catch (_e) {}
    }
    var runner = new AsyncFunction(
      'require',
      'window',
      'document',
      'location',
      '"use strict";\n' + source
    );
    var value = await runner(
      req || (typeof require === 'function' ? require : undefined),
      window,
      document,
      location
    );
    return {
      codeHash: operation.codeHash,
      detectedApis: detectedApis,
      elapsedMs: Date.now() - startedAt,
      executionType: operation.executionType,
      kind: 'suiteRunner',
      mutationDetected: mutationDetected,
      resultPreview: previewRunnerValue(value),
      value: serializeRunnerValue(value)
    };
  }

  async function runSuiteRunner(operation) {
    if (!operation.codeHash || !operation.executionType) throw new Error('SuiteRunner operation is missing required metadata.');
    var startedAt = Date.now();
    var detectedApis = detectRunnerApis(operation.source);
    var mutationDetected = hasMutationApi(operation.source);
    assertRunnerOperation(operation);
    if (operation.executionType === 'suiteql') return runSuiteRunnerSuiteQl(operation, detectedApis, startedAt, mutationDetected);
    if (operation.executionType === 'suitescript1' || operation.executionType === 'suitescript2') {
      return runSuiteRunnerScript(operation, detectedApis, startedAt, mutationDetected);
    }
    throw new Error('Unsupported SuiteRunner execution type.');
  }

  var ADVANCED_PDF_FIXED_SNIPPETS = {
    'freemarker-assign': '<#assign name = value>',
    'freemarker-comment': '<#-- TODO -->',
    'freemarker-if': '<#if condition>\n</#if>',
    'freemarker-if-close': '</#if>',
    'freemarker-if-open': '<#if condition>',
    'freemarker-list': '<#list items as item>\n</#list>',
    'freemarker-list-close': '</#list>',
    'freemarker-list-open': '<#list collection as item>',
    'freemarker-macro-close': '</#macro>',
    'freemarker-macro-open': '<#macro name>'
  };

  var ADVANCED_PDF_EDITOR_ID_SYMBOL = Symbol.for(
    'netsuite-powertoys.advanced-pdf-editor-identities.v1'
  );

  function advancedPdfEditorIdentityState() {
    var descriptor = Object.getOwnPropertyDescriptor(window, ADVANCED_PDF_EDITOR_ID_SYMBOL), existing = descriptor && descriptor.value;
    if (descriptor) {
      var ids = existing && Object.getOwnPropertyDescriptor(existing, 'ids');
      if (!ids || !(ids.value instanceof WeakMap) || Object.prototype.hasOwnProperty.call(ids.value, 'get') || Object.prototype.hasOwnProperty.call(ids.value, 'set')) throw new Error('Advanced PDF identity store is malformed.');
      ['apis', 'captures'].forEach(function(key) {
        var field = Object.getOwnPropertyDescriptor(existing, key);
        if (!field) Object.defineProperty(existing, key, { value: new WeakMap(), configurable: true });
        else if (!(field.value instanceof WeakMap) || Object.prototype.hasOwnProperty.call(field.value, 'get') || Object.prototype.hasOwnProperty.call(field.value, 'set')) throw new Error('Advanced PDF identity metadata is malformed.');
      });
      return existing;
    }
    var state = { ids: new WeakMap(), apis: new WeakMap(), captures: new WeakMap() };
    Object.defineProperty(window, ADVANCED_PDF_EDITOR_ID_SYMBOL, {
      configurable: true,
      value: state
    });
    return state;
  }

  function createAdvancedPdfEditorInstanceId() {
    var bytes = new Uint8Array(16);
    if (!window.crypto || typeof window.crypto.getRandomValues !== 'function') {
      throw new Error('Advanced PDF editor identity requires Web Crypto.');
    }
    window.crypto.getRandomValues(bytes);
    return Array.prototype.map.call(bytes, function (byte) {
      return byte.toString(16).padStart(2, '0');
    }).join('');
  }

  function advancedPdfEditorInstanceId(node, api) {
    var state = advancedPdfEditorIdentityState();
    var existing = WeakMap.prototype.get.call(state.ids, node);
    var originalApi = WeakMap.prototype.get.call(state.apis, node);
    if (typeof existing === 'string' && /^[a-f0-9]{32}$/.test(existing) && (!originalApi || originalApi === api)) { WeakMap.prototype.set.call(state.apis, node, api); return existing; }
    var id = createAdvancedPdfEditorInstanceId();
    WeakMap.prototype.set.call(state.ids, node, id);
    WeakMap.prototype.set.call(state.apis, node, api);
    return id;
  }

  function hasExactKeys(value, required, optional) {
    var allowed = required.concat(optional || []);
    var keys = Object.keys(value || {});
    return required.every(function (key) {
      return Object.prototype.hasOwnProperty.call(value, key);
    }) && keys.every(function (key) {
      return allowed.indexOf(key) >= 0;
    });
  }

  function assertAdvancedPdfTemplateOperation(operation) {
    if (typeof operation.templateId !== 'string' || !/^[1-9]\d{0,19}$/.test(operation.templateId)) {
      throw new Error('Advanced PDF operation requires a positive correlated template id.');
    }
    if (typeof operation.url !== 'string' || operation.url.length > 4096) {
      throw new Error('Advanced PDF operation requires a bounded target URL.');
    }
    var current = new URL(window.location.href);
    var requested = new URL(operation.url);
    [current, requested].forEach(function (page) {
      if (
        page.protocol !== 'https:'
        || !/(^|\.)netsuite(?:-staging)?\.com$/i.test(page.hostname)
        || page.username
        || page.password
        || page.port
        || page.pathname !== '/app/common/custom/advancedprint/pdftemplate.nl'
        || page.searchParams.getAll('id').length !== 1
        || page.searchParams.get('id') !== operation.templateId
      ) {
        throw new Error('Advanced PDF operation target did not match the exact template page.');
      }
    });
    if (
      requested.origin !== current.origin
      || requested.pathname !== current.pathname
      || requested.search !== current.search
    ) {
      throw new Error('Advanced PDF operation URL no longer matches the current page.');
    }
  }

  function advancedPdfCodeMirror6View(node) {
    var cmView = node && node.cmView;
    var rootView = cmView && cmView.rootView;
    var view = rootView && rootView.view;
    var tile = node && node.cmTile;
    if (!view && tile && tile.dom === node && tile.view && tile.view.contentDOM === node) view = tile.view;
    var state = view && view.state;
    var selection = state && state.selection && state.selection.main;
    if (
      !view
      || typeof view.dispatch !== 'function'
      || !state
      || !state.doc
      || typeof state.doc.toString !== 'function'
      || !selection
      || !Number.isSafeInteger(selection.from)
      || !Number.isSafeInteger(selection.to)
    ) return null;
    return view;
  }

  function parseAdvancedPdfEditorKey(editorKey) {
    var match = /^(ace|codemirror|codemirror6):([0-7])$/.exec(editorKey || '');
    return match ? { adapter: match[1], index: Number(match[2]) } : null;
  }

  function resolveAdvancedPdfEditor(editorKey, expectedInstanceId) {
    var parsed = parseAdvancedPdfEditorKey(editorKey);
    if (!parsed) throw new Error('Advanced PDF editor key is invalid.');
    if (typeof expectedInstanceId !== 'string' || !/^[a-f0-9]{32}$/.test(expectedInstanceId)) {
      throw new Error('Advanced PDF editor instance identity is invalid.');
    }
    var selector = parsed.adapter === 'ace'
      ? '.ace_editor'
      : parsed.adapter === 'codemirror'
        ? '.CodeMirror'
        : '.cm-content[contenteditable="true"]';
    var node = document.querySelectorAll(selector)[parsed.index];
    var editor = parsed.adapter === 'ace'
      ? node && ((node.env && node.env.editor) || node.aceEditor)
      : parsed.adapter === 'codemirror'
        ? node && node.CodeMirror
        : advancedPdfCodeMirror6View(node);
    if (
      !editor
      || (parsed.adapter !== 'codemirror6' && typeof editor.getValue !== 'function')
    ) {
      throw new Error('The correlated Advanced PDF editor is unavailable.');
    }
    var editorInstanceId = advancedPdfEditorInstanceId(node, editor);
    if (editorInstanceId !== expectedInstanceId) {
      throw new Error('The correlated Advanced PDF editor instance changed.');
    }
    return {
      node: node,
      adapter: parsed.adapter,
      editor: editor,
      editorInstanceId: editorInstanceId
    };
  }

  function advancedPdfResolvedEditorValue(resolved) {
    return resolved.adapter === 'codemirror6'
      ? resolved.editor.state.doc.toString()
      : resolved.editor.getValue();
  }

  function editorPositionOffset(value, line, column) {
    if (!Number.isSafeInteger(line) || !Number.isSafeInteger(column) || line < 0 || column < 0) {
      throw new Error('Advanced PDF editor cursor is invalid.');
    }
    var lines = value.split('\n');
    if (line >= lines.length || column > lines[line].length) {
      throw new Error('Advanced PDF editor cursor is outside the current value.');
    }
    var offset = column;
    for (var index = 0; index < line; index += 1) offset += lines[index].length + 1;
    return offset;
  }

  function resolveAdvancedPdfSuggestion(suggestion) {
    if (!suggestion || typeof suggestion !== 'object' || Array.isArray(suggestion)) {
      throw new Error('Advanced PDF suggestion is invalid.');
    }
    if (suggestion.type === 'snippet') {
      if (
        !hasExactKeys(suggestion, ['snippetId', 'type'])
        || !Object.prototype.hasOwnProperty.call(ADVANCED_PDF_FIXED_SNIPPETS, suggestion.snippetId)
      ) {
        throw new Error('Advanced PDF snippet is not allowlisted.');
      }
      return ADVANCED_PDF_FIXED_SNIPPETS[suggestion.snippetId];
    }
    if (
      suggestion.type !== 'existingToken'
      || !hasExactKeys(
        suggestion,
        ['sourceEditorInstanceId', 'sourceEditorKey', 'sourceHash', 'token', 'type']
      )
      || typeof suggestion.sourceEditorInstanceId !== 'string'
      || !/^[a-f0-9]{32}$/.test(suggestion.sourceEditorInstanceId)
      || !parseAdvancedPdfEditorKey(suggestion.sourceEditorKey)
      || typeof suggestion.sourceHash !== 'string'
      || !/^[a-f0-9]{16}$/.test(suggestion.sourceHash)
      || typeof suggestion.token !== 'string'
      || suggestion.token.length > 256
      || !/^\$\{[^{}\r\n\u0000-\u001f\u007f]{1,252}\}$/.test(suggestion.token)
    ) {
      throw new Error('Advanced PDF token provenance is invalid.');
    }
    var sourceValue = advancedPdfResolvedEditorValue(resolveAdvancedPdfEditor(
      suggestion.sourceEditorKey,
      suggestion.sourceEditorInstanceId
    ));
    if (
      typeof sourceValue !== 'string'
      || sourceValue.length > 1000000
      || sha256Hex(sourceValue).slice(0, 16) !== suggestion.sourceHash
      || sourceValue.indexOf(suggestion.token) < 0
    ) {
      throw new Error('Advanced PDF token must still exist in its correlated source editor.');
    }
    return suggestion.token;
  }

  function runAdvancedPdfEditorInsert(operation) {
    if (!hasExactKeys(
      operation,
      [
        'currentHash',
        'editorInstanceId',
        'editorKey',
        'kind',
        'suggestion',
        'templateId',
        'url'
      ]
    )) throw new Error('Advanced PDF editor insert payload is invalid.');
    assertAdvancedPdfTemplateOperation(operation);
    if (typeof operation.currentHash !== 'string' || !/^[a-f0-9]{16}$/.test(operation.currentHash)) {
      throw new Error('Advanced PDF editor insert requires a valid current hash.');
    }
    var resolved = resolveAdvancedPdfEditor(operation.editorKey, operation.editorInstanceId);
    var editor = resolved.editor;
    var before = advancedPdfResolvedEditorValue(resolved);
    if (typeof before !== 'string' || before.length > 1000000) {
      throw new Error('Advanced PDF editor value exceeded the allowed boundary.');
    }
    var beforeHash = sha256Hex(before).slice(0, 16);
    if (beforeHash !== operation.currentHash.toLowerCase()) {
      throw new Error('Advanced PDF editor changed before insertion.');
    }
    var inserted = resolveAdvancedPdfSuggestion(operation.suggestion);
    var applyReplacement;
    var startOffset;
    var endOffset;
    if (resolved.adapter === 'ace') {
      if (typeof editor.getSelectionRange !== 'function') {
        throw new Error('Advanced PDF Ace selection API is unavailable.');
      }
      var range = editor.getSelectionRange();
      startOffset = editorPositionOffset(
        before,
        Number(range && range.start && range.start.row),
        Number(range && range.start && range.start.column)
      );
      endOffset = editorPositionOffset(
        before,
        Number(range && range.end && range.end.row),
        Number(range && range.end && range.end.column)
      );
      var session = editor.session || (typeof editor.getSession === 'function' && editor.getSession());
      if (!session || typeof session.replace !== 'function') {
        throw new Error('Advanced PDF Ace replace API is unavailable.');
      }
      if (endOffset < startOffset) throw new Error('Advanced PDF Ace selection is reversed.');
      applyReplacement = function () { session.replace(range, inserted); };
    } else if (resolved.adapter === 'codemirror') {
      if (typeof editor.getCursor !== 'function' || typeof editor.replaceSelection !== 'function') {
        throw new Error('Advanced PDF CodeMirror selection API is unavailable.');
      }
      var from = editor.getCursor('from');
      var to = editor.getCursor('to');
      startOffset = editorPositionOffset(before, Number(from && from.line), Number(from && from.ch));
      endOffset = editorPositionOffset(before, Number(to && to.line), Number(to && to.ch));
      if (endOffset < startOffset) throw new Error('Advanced PDF CodeMirror selection is reversed.');
      applyReplacement = function () { editor.replaceSelection(inserted, 'end', '+nsp-advanced-pdf'); };
    } else {
      var mainSelection = editor.state.selection.main;
      startOffset = Number(mainSelection.from);
      endOffset = Number(mainSelection.to);
      if (
        !Number.isSafeInteger(startOffset)
        || !Number.isSafeInteger(endOffset)
        || startOffset < 0
        || endOffset < startOffset
        || endOffset > before.length
      ) {
        throw new Error('Advanced PDF CodeMirror 6 selection is invalid.');
      }
      applyReplacement = function () {
        editor.dispatch({
          changes: { from: startOffset, insert: inserted, to: endOffset },
          scrollIntoView: true,
          selection: { anchor: startOffset + inserted.length }
        });
      };
    }
    if (before.length - (endOffset - startOffset) + inserted.length > 1000000) {
      throw new Error('Advanced PDF editor insertion would exceed the allowed boundary.');
    }
    var expected = before.slice(0, startOffset) + inserted + before.slice(endOffset);
    if (advancedPdfResolvedEditorValue(resolved) !== before) {
      throw new Error('Advanced PDF editor changed while preparing the insertion.');
    }
    var commonResult = {
      adapter: resolved.adapter,
      beforeHash: beforeHash,
      editorInstanceId: resolved.editorInstanceId,
      editorKey: operation.editorKey,
      insertedHash: sha256Hex(inserted).slice(0, 16),
      insertedLength: inserted.length,
      kind: 'advancedPdfEditorInsert',
      templateId: operation.templateId
    };
    var after;
    try {
      applyReplacement();
      after = advancedPdfResolvedEditorValue(resolved);
    } catch (_mutationVerificationError) {
      return Object.assign({}, commonResult, {
        outcome: 'mutation-unverified'
      });
    }
    if (after !== expected) {
      return Object.assign({}, commonResult, {
        outcome: 'mutation-unverified'
      });
    }
    try {
      if (typeof editor.focus === 'function') editor.focus();
    } catch (_focusError) {
      // The insertion is already verified. Focus restoration is best-effort and
      // must never turn one successful mutation into a retryable failure.
    }
    return Object.assign({}, commonResult, {
      afterHash: sha256Hex(after).slice(0, 16),
      outcome: 'verified'
    });
  }

  function advancedPdfSaveEditFingerprint(control, templateId) {
    var tagName = control ? String(control.tagName).toLowerCase() : '';
    if (!control || control.id !== 'spn_multibutton_pdfsubmit' || (tagName !== 'span' && tagName !== 'div')) {
      return null;
    }
    var redwoodMain = tagName === 'div' ? control.querySelector('#btn_multibutton_pdfsubmit') : null;
    var redwoodArrow = tagName === 'div' ? control.querySelector('#child_multibutton_pdfsubmit') : null;
    if (tagName === 'div' && (
      !control.classList.contains('uir-multibutton')
      || !redwoodMain || String(redwoodMain.tagName).toLowerCase() !== 'button'
      || !redwoodArrow || String(redwoodArrow.tagName).toLowerCase() !== 'div'
      || !/^getNLMultiButtonByName\((['"])(multibutton_pdfsubmit)\1\)\.onMainButtonClick\(this\);return false;$/.test(redwoodMain.getAttribute('onclick') || '')
      || !/^getNLMultiButtonByName\((['"])(multibutton_pdfsubmit)\1\)\.onDropDownClick\(this, event\);$/.test(redwoodArrow.getAttribute('onclick') || '')
    )) return null;
    var parts = [
      'advanced-pdf-save-edit-control-v2',
      templateId,
      tagName,
      control.id,
      control.getAttribute('class'),
      control.getAttribute('data-widget'),
      control.getAttribute('role'),
      control.getAttribute('aria-label'),
      control.getAttribute('title'),
      control.getAttribute('onclick'),
      redwoodMain ? String(redwoodMain.tagName).toLowerCase() : '',
      redwoodMain ? redwoodMain.getAttribute('class') : '',
      redwoodMain ? redwoodMain.getAttribute('onclick') : '',
      redwoodArrow ? String(redwoodArrow.tagName).toLowerCase() : '',
      redwoodArrow ? redwoodArrow.getAttribute('class') : '',
      redwoodArrow ? redwoodArrow.getAttribute('onclick') : ''
    ].map(function (part) {
      var normalized = part === null ? '' : String(part);
      if (normalized.length > 1024 || /[\u0000-\u001f\u007f]/.test(normalized)) return null;
      return normalized;
    });
    if (parts.indexOf(null) >= 0) return null;
    return sha256Hex(parts.join('\n')).slice(0, 16);
  }

  function advancedPdfControlIsVisible(control) {
    for (var current = control; current; current = current.parentElement) {
      if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
      var style;
      try {
        style = window.getComputedStyle(current);
      } catch (_styleError) {
        return false;
      }
      if (
        style.display === 'none'
        || style.visibility === 'hidden'
        || style.visibility === 'collapse'
      ) return false;
    }
    return true;
  }

  function runAdvancedPdfSaveEdit(operation) {
    if (!hasExactKeys(
      operation,
      ['controlFingerprint', 'kind', 'templateId', 'url'],
      ['currentHash', 'editorInstanceId', 'editorKey']
    )) throw new Error('Advanced PDF Save & Edit payload is invalid.');
    assertAdvancedPdfTemplateOperation(operation);
    if (typeof operation.controlFingerprint !== 'string' || !/^[a-f0-9]{16}$/.test(operation.controlFingerprint)) {
      throw new Error('Advanced PDF Save & Edit control fingerprint is invalid.');
    }
    var hasEditorKey = Object.prototype.hasOwnProperty.call(operation, 'editorKey');
    var hasEditorInstanceId = Object.prototype.hasOwnProperty.call(operation, 'editorInstanceId');
    var hasCurrentHash = Object.prototype.hasOwnProperty.call(operation, 'currentHash');
    if (hasEditorKey !== hasCurrentHash || hasEditorKey !== hasEditorInstanceId) {
      throw new Error('Advanced PDF Save & Edit snapshot metadata must be supplied together.');
    }
    if (hasEditorKey) {
      if (typeof operation.currentHash !== 'string' || !/^[a-f0-9]{16}$/.test(operation.currentHash)) {
        throw new Error('Advanced PDF Save & Edit snapshot hash is invalid.');
      }
      var editorValue = advancedPdfResolvedEditorValue(resolveAdvancedPdfEditor(
        operation.editorKey,
        operation.editorInstanceId
      ));
      if (typeof editorValue !== 'string' || sha256Hex(editorValue).slice(0, 16) !== operation.currentHash.toLowerCase()) {
        throw new Error('Advanced PDF editor changed before Save & Edit delegation.');
      }
    }
    var control = document.getElementById('spn_multibutton_pdfsubmit');
    if (
      !control
      || !advancedPdfControlIsVisible(control)
      || control.getAttribute('aria-disabled') === 'true'
      || advancedPdfSaveEditFingerprint(control, operation.templateId) !== operation.controlFingerprint.toLowerCase()
    ) {
      throw new Error('Advanced PDF Save & Edit control failed identity or state validation.');
    }
    if (typeof window.NLMultiButton_doAction !== 'function') {
      throw new Error('NetSuite Save & Edit delegation API is unavailable.');
    }
    window.NLMultiButton_doAction('multibutton_pdfsubmit', 'submitedit');
    var result = {
      controlFingerprint: operation.controlFingerprint.toLowerCase(),
      delegated: true,
      kind: 'advancedPdfSaveEdit',
      templateId: operation.templateId
    };
    if (hasEditorKey) {
      result.currentHash = operation.currentHash.toLowerCase();
      result.editorInstanceId = operation.editorInstanceId;
      result.editorKey = operation.editorKey;
    }
    return result;
  }

  /* Saved Search mutations are deliberately a two-phase, draft-only contract.
     The hash is a value snapshot, not an object-incarnation token. The caller
     also owns exact DOM references and the background owns documentId/consent.
     MAIN installs no handlers or persistent state. Apply observes a caller-owned
     DOM lifetime marker solely for revocation, never as authorization. The page
     can observe/touch that marker: it is not a credential or a defense against
     a hostile page retaining/reinserting it. Storage/audit/native guards remain
     mandatory regardless of the marker's presence. */
  function isNewRelatedDraftUrl(operation, url) {
    // Legacy predicate name retained for the source-bound route fixture.
    // Only Results add and explicit single-row remove can reach the native
    // new-draft certificate below; route recognition alone grants no write.
    var resultsAction = operation.action === 'add'
      || (operation.action === 'remove' && operation.joinId === undefined);
    var types = url.searchParams.getAll('searchtype');
    var identifiedType = types.length === 1 && /^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(types[0]);
    var creates = url.searchParams.getAll('cu');
    var reloads = url.searchParams.getAll('reload');
    var supportedCreateFlags = creates.length <= 1 && (!creates.length || creates[0] === 'T')
      && reloads.length <= 1 && (!reloads.length || reloads[0] === 'T');
    // The native Create Saved Search transition may move its type into the main
    // form only. Route recognition is not authorization: capture/certification
    // below still requires that native hidden type and the empty main identity.
    var nativeCreateReload = types.length === 0 && creates.length === 1 && reloads.length === 1;
    return resultsAction && operation.dropdownName === 'rffield'
      && !url.searchParams.has('id') && !url.searchParams.has('searchid')
      && url.searchParams.getAll('e').length === 1 && url.searchParams.get('e') === 'F'
      && supportedCreateFlags && (identifiedType || nativeCreateReload);
  }

  function assertSavedSearchDraftOperation(operation, diagnostic) {
    var apply = operation.kind === 'savedSearchDraftApply';
    if ((!apply && operation.kind !== 'savedSearchDraftSnapshot') || !hasExactKeys(operation,
      ['kind', 'action', 'dropdownName', 'inputId', 'url'].concat(apply ? ['expectedHash', 'auditId', 'cancelMarkerId'] : []),
      ['fieldValues', 'joinId', 'fieldLabel', 'line', 'expectedOccurrence', 'transitionPlan'])) throw new Error('Invalid Saved Search draft contract.');
    if (operation.transitionPlan !== undefined) {
      var plan = operation.transitionPlan;
      if (operation.action !== 'remove' || operation.dropdownName !== 'rffield' || !operation.expectedOccurrence || !operation.expectedOccurrence.nativeRow
        || !plan || !hasExactKeys(plan, ['v', 'profile', 'attempt', 'domHash', 'candidateKey'], []) || plan.v !== 1 || plan.profile !== 'related-append-last'
        || typeof plan.attempt !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(plan.attempt) || typeof plan.domHash !== 'string' || !/^[a-f0-9]{64}$/.test(plan.domHash)
        || plan.candidateKey !== operation.expectedOccurrence.nativeRow.key) throw new Error('Invalid Saved Search removal plan.');
    }
    var names = ['dffield', 'fffilter', 'field', 'filterfilter', 'rffield', 'sort1', 'sort2', 'sort3'];
    var actions = ['select', 'selectMany', 'add', 'remove', 'removeBelow'];
    var field = function (value) { return typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,256}$/.test(value); };
    if (names.indexOf(operation.dropdownName) < 0 || actions.indexOf(operation.action) < 0
      || !field(operation.inputId) || typeof operation.url !== 'string' || operation.url.length > 4096
      || (apply && (typeof operation.expectedHash !== 'string' || !/^[a-f0-9]{64}$/.test(operation.expectedHash)
        || typeof operation.auditId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(operation.auditId)
        || typeof operation.cancelMarkerId !== 'string' || !/^nsp-draft-[A-Za-z0-9-]{1,100}$/.test(operation.cancelMarkerId)))) throw new Error('Invalid Saved Search draft target.');
    var hasValues = ['select', 'selectMany', 'add'].indexOf(operation.action) >= 0;
    if (hasValues) {
      if (!Array.isArray(operation.fieldValues) || operation.fieldValues.length < 1
        || operation.fieldValues.length > (operation.action === 'selectMany' ? 100 : 1)
        || !operation.fieldValues.every(field) || new Set(operation.fieldValues).size !== operation.fieldValues.length) {
        throw new Error('Invalid Saved Search field selection.');
      }
    } else if (operation.fieldValues !== undefined) throw new Error('Unexpected Saved Search field values.');
    if (operation.action === 'remove') {
      if (!Number.isInteger(operation.line) || operation.line < 0 || operation.line > 499) throw new Error('Invalid Saved Search row.');
    } else if (operation.line !== undefined) throw new Error('Unexpected Saved Search row.');
    if (Object.prototype.hasOwnProperty.call(operation, 'expectedOccurrence')) {
      var receipt = operation.expectedOccurrence;
      if (operation.action !== 'remove' || !receipt || typeof receipt !== 'object' || Array.isArray(receipt)
        || !hasExactKeys(receipt, ['fieldId', 'dropdownName', 'line', 'revision'], ['nativeRow'])
        || !field(receipt.fieldId) || receipt.dropdownName !== operation.dropdownName || receipt.line !== operation.line
        || typeof receipt.revision !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.revision)) throw new Error('Invalid Saved Search occurrence.');
      if (Object.prototype.hasOwnProperty.call(receipt, 'nativeRow')) {
        var nativeRow = receipt.nativeRow;
        if (!nativeRow || typeof nativeRow !== 'object' || Array.isArray(nativeRow)
          || !hasExactKeys(nativeRow, ['id', 'key', 'revision'], [])
          || nativeRow.id !== (operation.dropdownName === 'rffield' ? 'returnfields' : 'detailfields') + '_row_' + (operation.line + 1)
          || typeof nativeRow.key !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(nativeRow.key)
          || typeof nativeRow.revision !== 'string' || !/^[a-f0-9]{64}$/.test(nativeRow.revision)) throw new Error('Invalid Saved Search native occurrence.');
      }
    }
    if (['add', 'remove', 'removeBelow'].indexOf(operation.action) >= 0
      && ['rffield', 'dffield'].indexOf(operation.dropdownName) < 0) throw new Error('Invalid Saved Search Results target.');
    if (operation.joinId !== undefined || operation.fieldLabel !== undefined) {
      if (operation.action !== 'add' || operation.dropdownName !== 'rffield'
        || typeof operation.joinId !== 'string' || !/^[A-Za-z0-9_]{1,80}$/.test(operation.joinId)
        || typeof operation.fieldLabel !== 'string' || !operation.fieldLabel.trim() || operation.fieldLabel.length > 300) {
        throw new Error('Invalid Saved Search related field.');
      }
    }
    assertDirectEnvelope(directEnvelope);
    if (diagnostic) diagnostic.contractValid = true;
    var current = new URL(window.location.href);
    var expected = new URL(operation.url);
    var editFlags = current.searchParams.getAll('e');
    if (current.origin !== expected.origin || current.pathname !== expected.pathname || current.search !== expected.search
      || !/^\/app\/common\/search\/search\.nl$/i.test(current.pathname)
      || editFlags.length > 1
      || (editFlags.length === 1 && editFlags[0] !== 'T' && !isNewRelatedDraftUrl(operation, current))
      || ((current.searchParams.has('id') || current.searchParams.has('searchid'))
        && current.searchParams.get('e') !== 'T')) throw new Error('Saved Search is not an identified editable draft.');
  }

  function savedSearchBoundedValue(value, budget, depth) {
    budget.remaining -= 8;
    if (depth > 6 || budget.remaining < 0) throw new Error('Saved Search draft exceeds snapshot limits.');
    if (value === null || value === undefined) return value === undefined ? null : value;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      budget.remaining -= value.length;
      if (value.length > 10000 || budget.remaining < 0) throw new Error('Saved Search draft exceeds snapshot limits.');
      return value;
    }
    if (Array.isArray(value) && value.length <= 5000) {
      return value.map(function (item) { return savedSearchBoundedValue(item, budget, depth + 1); });
    }
    // Native line arrays contain serializable primitives, arrays or plain maps.
    // Do not invoke custom serializers, getters or stringify arbitrary objects.
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      var keys = Object.keys(value).sort();
      if (keys.length > 128) throw new Error('Saved Search draft shape is unsupported.');
      return keys.map(function (key) {
        var descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value') || key.length > 256) {
          throw new Error('Saved Search draft shape is unsupported.');
        }
        return [key, savedSearchBoundedValue(descriptor.value, budget, depth + 1)];
      });
    }
    throw new Error('Saved Search draft shape is unsupported.');
  }

  function savedSearchControlState(control, budget, hidden) {
    if (!control) throw new Error('Saved Search control is detached.');
    if (control === hidden) assertSavedSearchDraftHiddenOwnership(control);
    else if (control.ownerDocument !== document || !control.isConnected) throw new Error('Saved Search control is detached.');
    var state = [control.tagName, control.id, control.name || '', control.type || '', Boolean(control.disabled), Boolean(control.readOnly)];
    if (control.tagName === 'SELECT') {
      if (control.options.length > 5000) throw new Error('Saved Search catalogue exceeds snapshot limits.');
      state.push(Boolean(control.multiple), Array.from(control.options).map(function (option) {
        return [option.value, option.text, Boolean(option.selected), Boolean(option.disabled), Boolean(option.parentElement && option.parentElement.disabled)];
      }));
    } else state.push(control.value || '', Boolean(control.checked));
    return savedSearchBoundedValue(state, budget, 0);
  }

  // Identity carriers and API methods must be data properties. Metadata may
  // use compatible getters, but never serves as the terminal identity proof.
  // This bounded reflection does not establish a hostile-MAIN/Proxy boundary.
  function savedSearchDraftDataProperty(object, key) {
    if (!object || (typeof object !== 'object' && typeof object !== 'function')) return undefined;
    var current = object;
    for (var depth = 0; current && depth < 32; depth += 1) {
      var descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (descriptor) {
        if (!Object.prototype.hasOwnProperty.call(descriptor, 'value')) throw new Error('Saved Search identity is inaccessible.');
        return descriptor.value;
      }
      current = Object.getPrototypeOf(current);
    }
    if (current) throw new Error('Saved Search identity prototype limit exceeded.');
    return undefined;
  }

  function savedSearchDraftMethod(object, key, required) {
    var method = savedSearchDraftDataProperty(object, key);
    if (required && typeof method !== 'function') throw new Error('Saved Search native API is unavailable.');
    return typeof method === 'function' ? method : undefined;
  }

  function savedSearchDraftMachines() {
    var own = savedSearchDraftDataProperty(window, 'machines');
    if (own) {
      if (typeof own !== 'object') throw new Error('Saved Search machine registry is unverifiable.');
      return own;
    }
    // A verified data/absent Window property permits the ordinary lexical
    // lookup. TDZ and inaccessible bindings throw; no invented fallback.
    var lexical = typeof machines === 'undefined' ? null : machines;
    if (lexical && typeof lexical !== 'object') throw new Error('Saved Search lexical machine registry is unverifiable.');
    return lexical || null;
  }

  function assertSavedSearchDraftHiddenOwnership(hidden) {
    if (!hidden) return;
    // Current-realm instanceof misses foreign/adopted native nodes. Native
    // getters perform the DOM brand check and bypass own SDK-like accessors.
    // Altered intrinsics and hostile MAIN remain outside this contract.
    var prototype = Node.prototype;
    var typeGetter = Object.getOwnPropertyDescriptor(prototype, 'nodeType');
    var ownerGetter = Object.getOwnPropertyDescriptor(prototype, 'ownerDocument');
    var connectedGetter = Object.getOwnPropertyDescriptor(prototype, 'isConnected');
    if (!typeGetter || typeof typeGetter.get !== 'function'
      || !ownerGetter || typeof ownerGetter.get !== 'function'
      || !connectedGetter || typeof connectedGetter.get !== 'function') {
      throw new Error('Saved Search native DOM ownership is unavailable.');
    }
    var type;
    try {
      type = typeGetter.get.call(hidden);
    } catch (_brandError) {
      if (_brandError instanceof TypeError) return; // Ordinary non-DOM SDK object.
      throw new Error('Saved Search native DOM brand is unverifiable.');
    }
    // DOM-compatible implementations may return undefined for an unbranded
    // object. No property on the SDK object is read to classify that result.
    if (type === undefined) return;
    if (!Number.isInteger(type) || type < 1 || type > 12
      || ownerGetter.get.call(hidden) !== document || connectedGetter.get.call(hidden) !== true) {
      throw new Error('Saved Search hidden control is detached or belongs to another document.');
    }
  }

  function resolveSavedSearchDraftTarget(operation) {
    var inputs = Array.from(document.querySelectorAll('[id]')).filter(function (element) { return element.id === operation.inputId; });
    if (inputs.length !== 1) throw new Error('Saved Search input is missing or ambiguous.');
    var input = inputs[0];
    if ((input.tagName !== 'INPUT' && input.tagName !== 'SELECT') || input.disabled || input.readOnly
      || !input.isConnected || input.ownerDocument !== document || !input.form || !input.form.isConnected || input.form.ownerDocument !== document) {
      throw new Error('Saved Search input is not an editable native form control.');
    }
    var normalizedName = (input.name || input.id).replace(/^inpt_/i, '').replace(/_\d+$/, '').toLowerCase();
    if (normalizedName !== operation.dropdownName) throw new Error('Saved Search input binding does not match.');
    if (input.tagName === 'SELECT') {
      if (operation.action !== 'select' && operation.action !== 'selectMany') throw new Error('Saved Search native select action is unsupported.');
      if (operation.action === 'selectMany' && !input.multiple) throw new Error('Saved Search selector is not multiple.');
      return { document: document, root: document.documentElement, input: input, form: input.form, formAttribute: input.getAttribute('form'), native: true };
    }
    // Only the current document's actual input reference is authoritative.
    // Parent/top registries and equal IDs on another element are not fallbacks.
    var registry = savedSearchDraftDataProperty(window, 'dropdowns');
    if (!registry || typeof registry !== 'object' || Object.keys(registry).length > 5000) throw new Error('Saved Search dropdown registry is unavailable.');
    var candidates = Array.from(new Set(Object.keys(registry).map(function (key) { return savedSearchDraftDataProperty(registry, key); }))).filter(function (candidate) {
      return candidate && savedSearchDraftDataProperty(candidate, 'name') === operation.dropdownName
        && savedSearchDraftDataProperty(candidate, 'inpt') === input;
    });
    if (candidates.length !== 1 || operation.action === 'selectMany') throw new Error('Saved Search dropdown is ambiguous or unsupported.');
    var dropdown = candidates[0];
    var hidden = savedSearchDraftDataProperty(dropdown, 'hddn');
    assertSavedSearchDraftHiddenOwnership(hidden);
    var target = { document: document, root: document.documentElement, input: input, form: input.form,
      formAttribute: input.getAttribute('form'), native: false, dropdown: dropdown, hidden: hidden };
    var resultsSelector = operation.dropdownName === 'rffield' || operation.dropdownName === 'dffield';
    var bound = savedSearchDraftDataProperty(hidden, 'machine');
    if (resultsSelector || bound) {
      var name = resultsSelector ? (operation.dropdownName === 'rffield' ? 'returnfields' : 'detailfields') : savedSearchDraftDataProperty(bound, 'name');
      var ownMachines = savedSearchDraftMachines();
      var local = resultsSelector && savedSearchDraftDataProperty(ownMachines, name);
      if (bound && local && bound !== local) throw new Error('Saved Search machine binding is ambiguous.');
      var machine = bound || local;
      if (!machine || typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(name)
        || savedSearchDraftDataProperty(machine, 'name') !== name) {
        throw new Error('Saved Search machine does not expose a verifiable draft.');
      }
      target.machine = machine;
    }
    return target;
  }

  function validateSavedSearchDraftApis(operation, target, manager) {
    if (target.native) return;
    if (operation.action === 'select' || operation.joinId !== undefined) savedSearchDraftMethod(target.dropdown, 'setAndClose', true);
    savedSearchDraftMethod(target.dropdown, 'getIndexForValue', false);
    if (operation.joinId !== undefined) {
      savedSearchDraftMethod(target.dropdown, 'addOption', true);
      savedSearchDraftMethod(window, 'setRfType', true);
    }
    if (target.machine) {
      if (manager !== undefined) savedSearchDraftMethod(manager, 'getLineArray', true);
      savedSearchDraftMethod(target.machine, 'getLineCount', false);
      if (operation.action !== 'select') {
        ['clearline', 'buildtable', 'deleteline'].forEach(function (key) { savedSearchDraftMethod(target.machine, key, true); });
      }
      if (operation.action === 'add') savedSearchDraftMethod(target.machine, 'insertdata', true);
    }
  }

  function readSavedSearchDraftMetadata(operation, target) {
    if (target.native) return {};
    var values = target.dropdown.valueArray;
    if (!Array.isArray(values) || values.length > 5000) throw new Error('Saved Search native catalogue is unavailable.');
    var manager = target.machine ? target.machine.dataManager : undefined;
    if (target.machine && !manager) throw new Error('Saved Search native manager is unavailable.');
    validateSavedSearchDraftApis(operation, target, manager);
    return { values: values, manager: manager };
  }

  function savedSearchTypeControls() {
    return Array.from(document.querySelectorAll('input[name="searchtype"], input#searchtype, select[name="searchtype"], select#searchtype'));
  }

  function captureSavedSearchRelatedType(operation) {
    // Classic owns this field in the main form, separately from the Results
    // machine form. Never accept a client-supplied type or ambiguous DOM source.
    var controls = savedSearchTypeControls();
    if (controls.length > 1) throw new Error('Saved Search type is ambiguous.');
    var control = controls[0];
    var form = control && control.form;
    if (control && (!control.isConnected || control.ownerDocument !== document
      || !form || !form.isConnected || form.ownerDocument !== document
      || /^(password|file|button|submit|reset|image)$/i.test(control.type || ''))) {
      throw new Error('Saved Search type owner is unavailable.');
    }
    var value = control ? normalizeValue(control.value) : new URL(operation.url).searchParams.get('searchtype');
    if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(value)) {
      throw new Error('Saved Search type for the related catalogue is unavailable.');
    }
    return { control: control, form: form, formAttribute: control ? control.getAttribute('form') : null,
      value: value, fingerprint: [value, control ? [control.tagName, control.id, control.name, control.type,
        control.getAttribute('form'), form.getAttribute('id'), form.getAttribute('name')] : null] };
  }

  function certifySavedSearchRelatedType(source) {
    if (!source) return;
    var controls = savedSearchTypeControls();
    if (!source.control) {
      if (controls.length) throw new Error('Saved Search type source changed.');
      return;
    }
    var control = source.control;
    var form = source.form;
    if (controls.length !== 1 || controls[0] !== control || !control.isConnected || control.ownerDocument !== document
      || !form.isConnected || form.ownerDocument !== document || control.form !== form
      || control.getAttribute('form') !== source.formAttribute
      || /^(password|file|button|submit|reset|image)$/i.test(control.type || '') || normalizeValue(control.value) !== source.value
      || JSON.stringify([source.value, [control.tagName, control.id, control.name, control.type, control.getAttribute('form'),
        form.getAttribute('id'), form.getAttribute('name')]]) !== JSON.stringify(source.fingerprint)) {
      throw new Error('Saved Search original type owner changed.');
    }
  }

  function savedSearchNewDraftIdentityControls(main) {
    return Array.from(document.querySelectorAll('input, select, textarea')).filter(function (control) {
      return control.form === main && (control.id === 'id' || control.name === 'id' || control.id === 'searchid' || control.name === 'searchid');
    });
  }

  function savedSearchNewDraftMainForms() {
    return Array.from(document.querySelectorAll('form[id="main_form"], form[name="main_form"]'));
  }

  function certifyNewRelatedDraft(target) {
    var source = target.newRelatedDraft;
    if (!source) return;
    var forms = savedSearchNewDraftMainForms();
    var main = source.form;
    var identities = savedSearchNewDraftIdentityControls(main);
    var identity = source.control;
    var type = target.relatedType;
    // Native form attributes, not named form properties: an input named `id`
    // legitimately shadows main_form.id in the observed Classic editor.
    if (forms.length !== 1 || forms[0] !== main || !main.isConnected || main.ownerDocument !== document
      || main.getAttribute('id') !== 'main_form' || main.getAttribute('name') !== 'main_form'
      || identities.length !== 1 || identities[0] !== identity || !identity.isConnected || identity.ownerDocument !== document
      || identity.tagName !== 'INPUT' || identity.type !== 'hidden' || identity.id !== 'id' || identity.name !== 'id'
      || identity.form !== main || identity.getAttribute('form') !== source.formAttribute || identity.value !== ''
      || !type || !type.control || type.form !== main || type.value !== source.searchType
      || type.control.tagName !== 'INPUT' || type.control.type !== 'hidden'
      || type.control.id !== 'searchtype' || type.control.name !== 'searchtype'
      || target.native || !target.machine || target.form === main
      || target.form.getAttribute('id') !== 'returnfields_form' || target.form.getAttribute('name') !== 'returnfields_form') {
      throw new Error('Saved Search new draft identity is unverifiable.');
    }
  }

  function captureNewRelatedDraft(operation, target) {
    var url = new URL(operation.url);
    if (!isNewRelatedDraftUrl(operation, url)) return;
    var forms = savedSearchNewDraftMainForms();
    if (forms.length !== 1) throw new Error('Saved Search new draft identity is missing or ambiguous.');
    var identities = savedSearchNewDraftIdentityControls(forms[0]);
    if (identities.length !== 1) throw new Error('Saved Search new draft identity is missing or ambiguous.');
    var identity = identities[0];
    target.newRelatedDraft = { form: forms[0], control: identity, formAttribute: identity.getAttribute('form'),
      searchType: url.searchParams.has('searchtype') ? url.searchParams.get('searchtype') : target.relatedType.value };
    certifyNewRelatedDraft(target);
    target.newRelatedDraft.fingerprint = [target.newRelatedDraft.searchType, forms[0].getAttribute('id'), forms[0].getAttribute('name'),
      identity.id, identity.name, identity.type, identity.getAttribute('form'), ''];
  }

  function certifySavedSearchDraftBinding(operation, target, marker, domOnly, metadata) {
    assertSavedSearchDraftOperation(operation);
    var inputs = Array.from(document.querySelectorAll('[id]')).filter(function (element) { return element.id === operation.inputId; });
    var normalizedName = (target.input.name || target.input.id).replace(/^inpt_/i, '').replace(/_\d+$/, '').toLowerCase();
    if (document !== target.document || document.documentElement !== target.root
      || target.input.ownerDocument !== target.document || target.form.ownerDocument !== target.document
      || !target.input.isConnected || !target.form.isConnected || target.input.form !== target.form
      || target.input.getAttribute('form') !== target.formAttribute || inputs.length !== 1 || inputs[0] !== target.input
      || target.input.disabled || target.input.readOnly || normalizedName !== operation.dropdownName
      || (marker && resolveSavedSearchDraftLifetime(operation.cancelMarkerId) !== marker)) {
      throw new Error('Saved Search original DOM owner is unverifiable.');
    }
    certifySavedSearchRelatedType(target.relatedType);
    certifyNewRelatedDraft(target);
    if (domOnly) return;
    // Terminal phase: only passive SDK data descriptors follow the DOM proof.
    // No catalogue/manager getter, reader, probe or callback follows this phase.
    var live = resolveSavedSearchDraftTarget(operation);
    if (live.document !== target.document || live.root !== target.root || live.input !== target.input
      || live.form !== target.form || live.formAttribute !== target.formAttribute || live.native !== target.native
      || live.dropdown !== target.dropdown || live.hidden !== target.hidden || live.machine !== target.machine) {
      throw new Error('Saved Search original SDK binding is unverifiable.');
    }
    validateSavedSearchDraftApis(operation, target, metadata && metadata.manager);
  }

  function savedSearchMachineState(machine, budget, afterMutation, manager) {
    manager = manager || machine.dataManager;
    var lines = savedSearchDraftMethod(manager, 'getLineArray', true).call(manager);
    if (!Array.isArray(lines) || lines.length > 500) throw new Error('Saved Search lines are unavailable or exceed the limit.');
    var countMethod = savedSearchDraftMethod(machine, 'getLineCount', false);
    var count = countMethod ? Number(countMethod.call(machine)) : lines.length;
    var active = Number(machine.currentRowNum);
    if (!Number.isInteger(count) || count !== lines.length || !Number.isInteger(active) || active < 1 || (!afterMutation && active > count + 1)) {
      throw new Error('Saved Search native row state is inconsistent.');
    }
    return { active: active, count: count, lines: savedSearchBoundedValue(lines, budget, 0) };
  }

  function savedSearchMachineRevision(state) {
    return sha256Hex(JSON.stringify([state.count, state.lines]));
  }

  function certifySavedSearchOccurrence(operation, state) {
    var receipt = operation.expectedOccurrence;
    if (receipt && (receipt.revision !== savedSearchMachineRevision(state)
      || !savedSearchLineContains(state.lines[receipt.line], receipt.fieldId))) {
      throw new Error('Saved Search confirmed occurrence changed.');
    }
  }

  function savedSearchNativeOccurrence(operation, line) {
    var machine = operation.dropdownName === 'rffield' ? 'returnfields' : 'detailfields';
    var tables = document.querySelectorAll('table[id="' + machine + '_splits"]');
    if (tables.length !== 1) return;
    var rows = Array.from(tables[0].querySelectorAll('tr[id^="' + machine + '_row_"]'))
      .filter(function (row) { var match = row.id.match(new RegExp('^' + machine + '_row_([1-9]\\d{0,2})$'));
        return row.closest('table') === tables[0] && match && row.getAttribute('data-line-number') === match[1]
          && row.cells.length >= 2 && !row.querySelector('input,select,textarea,[contenteditable]'); });
    var row = rows[line];
    if (!row || row.id !== machine + '_row_' + (line + 1) || row.getAttribute('data-line-number') !== String(line + 1)
      || row.querySelector('input,select,textarea,[contenteditable]') || !row.cells[1] || row.outerHTML.length > 100000) return;
    var key = row.getAttribute('data-line-id');
    if (!key || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key)) return;
    return { id: row.id, key: key, revision: sha256Hex(savedSearchNativeOccurrenceMarkup(row)) };
  }

  function savedSearchNativeOccurrenceMarkup(row) {
    var clone = row.cloneNode(true);
    clone.querySelectorAll('[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot], [data-nsp-field-id-badge="1"]')
      .forEach(function (node) { if (!node.matches('td,th,tr,table')) node.remove(); });
    [clone].concat(Array.from(clone.querySelectorAll('*'))).forEach(function (node) {
      node.removeAttribute('class'); node.removeAttribute('style'); node.removeAttribute('data-nsp-field-highlight');
    });
    return clone.outerHTML;
  }

  function savedSearchOptionIndex(dropdown, value) {
    var indices = [];
    dropdown.valueArray.forEach(function (candidate, index) { if (String(candidate) === value) indices.push(index); });
    if (indices.length !== 1) throw new Error('Saved Search field is missing or ambiguous in its native catalogue.');
    var indexMethod = savedSearchDraftMethod(dropdown, 'getIndexForValue', false);
    if (indexMethod && Number(indexMethod.call(dropdown, value)) !== indices[0]) {
      throw new Error('Saved Search option index changed.');
    }
    return indices[0];
  }

  function captureSavedSearchDraft(operation, diagnostic) {
    if (diagnostic) diagnostic.code = 'receiver-route';
    assertSavedSearchDraftOperation(operation, diagnostic);
    if (diagnostic) diagnostic.code = 'receiver-target';
    var target = resolveSavedSearchDraftTarget(operation);
    if (diagnostic) diagnostic.code = 'receiver-native-type';
    // Standard additions and removals need the same native type/identity proof
    // as Related additions, independently of the Related-only catalogue fetch.
    if (operation.joinId !== undefined || isNewRelatedDraftUrl(operation, new URL(operation.url))) {
      target.relatedType = captureSavedSearchRelatedType(operation);
    }
    if (diagnostic) diagnostic.code = 'receiver-new-draft';
    captureNewRelatedDraft(operation, target);
    if (diagnostic) diagnostic.code = 'receiver-native-api';
    var metadata = readSavedSearchDraftMetadata(operation, target);
    if (diagnostic) diagnostic.code = 'receiver-native-state';
    var budget = { remaining: 1000000 };
    var controls = Array.from(target.form.elements).filter(function (control) {
      // Authentication/session controls are not draft data and are never read.
      return ['INPUT', 'SELECT', 'TEXTAREA'].indexOf(control.tagName) >= 0
        && !/^(password|file|button|submit|reset|image)$/i.test(control.type || '')
        && !/(csrf|token|session|nonce|password|credential|secret)/i.test((control.name || '') + ' ' + control.id);
    });
    if (controls.length > 1000) throw new Error('Saved Search form exceeds snapshot limits.');
    var state = { url: operation.url, action: operation.action, dropdownName: operation.dropdownName,
      inputId: operation.inputId, values: operation.fieldValues || null, joinId: operation.joinId || null,
      line: operation.line === undefined ? null : operation.line, form: [target.form.id, target.form.name, target.form.getAttribute('action') || ''],
      controls: controls.map(function (control) { return savedSearchControlState(control, budget, target.hidden); }) };
    if (target.relatedType) state.relatedType = target.relatedType.fingerprint;
    if (target.newRelatedDraft) state.newRelatedDraft = target.newRelatedDraft.fingerprint;
    if (target.native) {
      operation.fieldValues.forEach(function (value) {
        var options = Array.from(target.input.options).filter(function (option) { return option.value === value; });
        if (options.length !== 1 || options[0].disabled || (options[0].parentElement && options[0].parentElement.disabled)) {
          throw new Error('Saved Search field is unavailable in the native select.');
        }
      });
    } else {
      state.catalogue = savedSearchBoundedValue(metadata.values, budget, 0);
      state.hiddenValue = savedSearchBoundedValue(target.hidden ? normalizeValue(target.hidden.value) : '', budget, 0);
      if (operation.action === 'select') savedSearchDraftMethod(target.dropdown, 'setAndClose', true);
      if (operation.joinId !== undefined) {
        savedSearchOptionIndex(target.dropdown, operation.joinId);
        savedSearchDraftMethod(window, 'setRfType', true);
        savedSearchDraftMethod(target.dropdown, 'addOption', true);
        savedSearchDraftMethod(target.dropdown, 'setAndClose', true);
      } else if (operation.fieldValues) operation.fieldValues.forEach(function (value) { savedSearchOptionIndex(target.dropdown, value); });
    }
    if (target.machine) {
      state.machine = savedSearchMachineState(target.machine, budget, false, metadata.manager);
      certifySavedSearchOccurrence(operation, state.machine);
      if (operation.expectedOccurrence) state.expectedOccurrence = operation.expectedOccurrence;
      if (operation.transitionPlan) {
        var planRow = document.getElementById(operation.expectedOccurrence.nativeRow.id);
        if (!planRow.closest('table').contains(target.input) || !target.input.closest('tr') || /^returnfields_row_/.test(target.input.closest('tr').id)) throw new Error('Unsupported Saved Search editor topology.');
        var planWitness = createSavedSearchRemovalTransition(planRow.closest('table'), planRow, sha256Hex, operation.transitionPlan.attempt);
        try {
          if (JSON.stringify(planWitness.plan) !== JSON.stringify(operation.transitionPlan)) throw new Error('Saved Search removal plan changed.');
          state.transitionPlan = operation.transitionPlan;
        } finally { planWitness.dispose(); }
      }
      if (operation.action === 'add' && state.machine.count >= 500) throw new Error('Saved Search draft has reached the row limit.');
      if (operation.action === 'remove' && operation.line >= state.machine.count) throw new Error('Saved Search row no longer exists.');
    }
    var hash = sha256Hex(JSON.stringify(state));
    if (diagnostic) diagnostic.code = 'receiver-continuity';
    certifySavedSearchDraftBinding(operation, target, null, false, metadata);
    return { target: target, state: state, hash: hash };
  }

  async function readSavedSearchRelatedOption(operation, snapshot, assertCurrent) {
    var type = snapshot.target.relatedType.value;
    var url = new URL('/app/common/search/search.nl', operation.url);
    url.searchParams.set('resultjoin', operation.joinId);
    url.searchParams.set('sel', operation.dropdownName);
    url.searchParams.set('mach', 'returnfields');
    url.searchParams.set('ifrmcntnr', 'T');
    url.searchParams.set('searchtype', type);
    var controller = new AbortController();
    var rejectDeadline;
    var deadline = new Promise(function (_resolve, reject) { rejectDeadline = reject; });
    var timer = setTimeout(function () {
      controller.abort();
      rejectDeadline(new Error('Saved Search related catalogue timed out.'));
    }, Math.max(1, directEnvelope.expiresAt - Date.now()));
    var bounded = function (work) { return Promise.race([work, deadline]); };
    var reader;
    try {
      assertCurrent();
      var response = await bounded(fetch(url.href, { method: 'GET', credentials: 'same-origin', redirect: 'error', signal: controller.signal }));
      assertCurrent();
      if (!response.ok || Number(response.headers.get('content-length') || 0) > 1500000) throw new Error('Saved Search related catalogue is unavailable.');
      var text = '';
      if (response.body && typeof response.body.getReader === 'function') {
        reader = response.body.getReader();
        var decoder = new TextDecoder();
        var bytes = 0;
        while (true) {
          var chunk = await bounded(reader.read());
          assertCurrent();
          if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > 1500000) throw new Error('Saved Search related catalogue exceeds the limit.');
          text += decoder.decode(chunk.value, { stream: true });
        }
        text += decoder.decode();
      } else {
        text = await bounded(response.text());
        assertCurrent();
        if (text.length > 1500000) throw new Error('Saved Search related catalogue exceeds the limit.');
      }
      var parsed = new DOMParser().parseFromString(text, 'text/html');
      var catalogues = parsed.querySelectorAll('.ns-dropdown[data-name="rffield"][data-options]');
      if (catalogues.length !== 1) throw new Error('Saved Search related catalogue is ambiguous.');
      var options = JSON.parse(catalogues[0].getAttribute('data-options'));
      if (!Array.isArray(options) || options.length > 5000) throw new Error('Saved Search related catalogue is unsupported.');
      var matches = options.filter(function (option) { return option && option.value === operation.fieldValues[0]; });
      if (matches.length !== 1 || matches[0].disabled === true || typeof matches[0].text !== 'string' || !matches[0].text.trim() || matches[0].text.length > 300) {
        throw new Error('Saved Search related field is not in the native catalogue.');
      }
      // Use the native label, never a client-provided label for addOption.
      return { value: matches[0].value, label: matches[0].text };
    } finally {
      clearTimeout(timer);
      controller.abort();
      // Cancellation is best effort, never awaited: an untrusted response can
      // return a never-settling cancel promise even after the deadline expires.
      if (reader) {
        try { void Promise.resolve(reader.cancel()).catch(function () {}); } catch (_cancelError) {}
        try { reader.releaseLock(); } catch (_releaseError) {}
      }
    }
  }

  function savedSearchApplyResult(operation, outcome, affected, line, diagnostic) {
    var result = { kind: 'savedSearchDraftApply', action: operation.action, outcome: outcome, affectedCount: affected };
    if (line !== undefined) result.line = line;
    if (diagnostic && outcome !== 'applied') result.diagnostic = diagnostic;
    return result;
  }

  function savedSearchSummaryResult(operation, outcome, affected) {
    var result = { kind: 'savedSearchSummaryNativeApply', selection: operation.selection, outcome: outcome, affectedCount: affected };
    if (outcome === 'committed-visible') result.displayLabel = operation.selection === 'group' ? 'Group' : '';
    return result;
  }

  function visibleSummaryText(value) {
    return normalizeValue(value).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function savedSearchSummaryPubliclyExcluded(node) {
    if (!node || node.nodeType !== 1) return true;
    if (node.closest('[id^="nsp-"], [data-nsp-overlay-portal], [data-nsp-workbench], [data-nsp-command-center]')) return true;
    for (var current = node; current; current = current.parentElement) {
      if (current.hidden || current.hasAttribute('hidden') || current.getAttribute('aria-hidden') === 'true') return true;
      var style = window.getComputedStyle(current);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return true;
    }
    return false;
  }

  function savedSearchSummaryPublicSnapshot(target, activeInput) {
    var rows = Array.from(target.table.querySelectorAll('tr[id^="returnfields_row_"]')).filter(function (row) { return row.closest('table') === target.table && row.closest('form') === target.form; });
    if (!rows.length || rows.length > 500 || new Set(rows.map(function (row) { return row.id; })).size !== rows.length) throw new Error('Saved Search Summary rows are ambiguous.');
    return rows.map(function (row) {
      if (!/^returnfields_row_[1-9]\d{0,2}$/.test(row.id)) throw new Error('Saved Search Summary row is invalid.');
      var line = normalizeValue(row.getAttribute('data-line-number'));
      if (!/^[1-9]\d{0,2}$/.test(line)) throw new Error('Saved Search Summary row line is invalid.');
      var cells = Array.from(row.querySelectorAll('td')).filter(function (cell) { return cell.closest('tr') === row; });
      if (!cells.length || cells.length > 100) throw new Error('Saved Search Summary cells are invalid.');
      var keys = new Set();
      return [row.id, line, cells.map(function (cell, index) {
        var key = cell.getAttribute('data-field-name') || 'cell:' + index;
        if (keys.has(key)) throw new Error('Saved Search Summary cell keys are ambiguous.');
        keys.add(key);
        var controls = Array.from(cell.querySelectorAll('input,select,textarea')).filter(function (control) {
          return control !== activeInput && !savedSearchSummaryPubliclyExcluded(control)
            && !(control.tagName === 'INPUT' && (/^(hidden|checkbox|radio)$/i.test(normalizeValue(control.type))));
        });
        var fieldEditor = key === 'rffield' && controls.length === 1 && controls[0].tagName === 'INPUT';
        if ((controls.length && !fieldEditor) || (cell === target.cell && activeInput && activeInput.closest('td[data-field-name="rfsummary"]') !== cell)) throw new Error('Saved Search Summary has a pending visible editor.');
        var clone = cell.cloneNode(true); Array.from(clone.querySelectorAll('script,style,textarea,select,[id^="nsp-"],[data-nsp-overlay-portal],[data-nsp-workbench],[data-nsp-command-center]')).forEach(function (node) { node.remove(); });
        var display = cell === target.cell && activeInput ? visibleSummaryText(activeInput.value) : fieldEditor ? visibleSummaryText(controls[0].value) : visibleSummaryText(clone.textContent);
        var checks = Array.from(cell.querySelectorAll('input[type="checkbox"],input[type="radio"]')).filter(function (control) { return !savedSearchSummaryPubliclyExcluded(control); }).map(function (control) { return normalizeValue(control.type).toLowerCase() + ':' + (control.checked ? '1' : '0'); }).join(',');
        return [key, display, checks];
      })];
    });
  }

  function savedSearchSummaryExpectedSnapshot(snapshot, rowId, label) {
    var expected = JSON.parse(JSON.stringify(snapshot));
    var row = expected.find(function (item) { return item[0] === rowId; });
    if (!row) throw new Error('Saved Search Summary target row is missing.');
    var cells = row[2], summary = cells.filter(function (cell) { return cell[0] === 'rfsummary'; });
    if (summary.length !== 1) throw new Error('Saved Search Summary target cell is missing.');
    summary[0][1] = label;
    return expected;
  }

  function assertSavedSearchSummaryOperation(operation) {
    var keys = ['kind', 'featureId', 'selection', 'inputId', 'inputName', 'formId', 'tableId', 'rowId', 'rowLine', 'targetFingerprint', 'baselineFingerprint', 'batchFingerprint', 'auditPayloadHash', 'auditId', 'nonce', 'issuedAt', 'expiresAt', 'url'];
    if (!operation || operation.kind !== 'savedSearchSummaryNativeApply' || !hasExactKeys(operation, keys, [])
      || operation.featureId !== 'saved-search-summary-mass-setter' || (operation.selection !== 'group' && operation.selection !== 'none')
      || !/^inpt_rfsummary_[1-9]\d{0,2}$/.test(normalizeValue(operation.inputId)) || operation.inputName !== 'inpt_rfsummary'
      || operation.formId !== 'returnfields_form' || operation.tableId !== 'returnfields_splits'
      || !/^returnfields_row_[1-9]\d{0,2}$/.test(normalizeValue(operation.rowId)) || !Number.isInteger(operation.rowLine) || operation.rowLine < 1 || operation.rowLine > 500
      || !/^[a-f0-9]{64}$/.test(normalizeValue(operation.targetFingerprint)) || !/^[a-f0-9]{64}$/.test(normalizeValue(operation.baselineFingerprint)) || !/^[a-f0-9]{64}$/.test(normalizeValue(operation.batchFingerprint)) || !/^[a-f0-9]{64}$/.test(normalizeValue(operation.auditPayloadHash)) || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(normalizeValue(operation.auditId))
      || !/^nsp-summary-[A-Za-z0-9-]{1,100}$/.test(normalizeValue(operation.nonce)) || !Number.isInteger(operation.issuedAt) || !Number.isInteger(operation.expiresAt)
      || operation.issuedAt > Date.now() || operation.expiresAt <= operation.issuedAt || operation.expiresAt - operation.issuedAt > 5000 || Date.now() >= operation.expiresAt) throw new Error('Invalid Saved Search Summary native contract.');
    var requested = new URL(operation.url, window.location.href), current = new URL(window.location.href);
    if (requested.protocol !== 'https:' || requested.username || requested.password || requested.port || requested.pathname !== '/app/common/search/search.nl'
      || requested.origin !== current.origin || requested.pathname !== current.pathname || requested.search !== current.search) throw new Error('Saved Search Summary target changed.');
  }

  function resolveSavedSearchSummaryTarget(operation) {
    var inputs = Array.from(document.querySelectorAll('[id]')).filter(function (element) { return element.id === operation.inputId; });
    if (inputs.length !== 1 || inputs[0].tagName !== 'INPUT') throw new Error('Saved Search Summary input is missing or ambiguous.');
    var input = inputs[0], normalizedName = normalizeValue(input.name || input.id).replace(/^inpt_/i, '').replace(/_\d+$/, '').toLowerCase();
    var form = document.getElementById(operation.formId), table = document.getElementById(operation.tableId), row = document.getElementById(operation.rowId);
    var cell = input.closest('td[data-field-name="rfsummary"]');
    if (normalizedName !== 'rfsummary' || input.name !== operation.inputName || input.disabled || input.readOnly || !input.isConnected || input.ownerDocument !== document
      || !form || form.tagName !== 'FORM' || !form.isConnected || form.ownerDocument !== document || input.form !== form
      || !table || table.tagName !== 'TABLE' || !table.isConnected || table.ownerDocument !== document || !form.contains(table)
      || !row || row.tagName !== 'TR' || !row.isConnected || row.ownerDocument !== document || row.closest('table') !== table
      || normalizeValue(row.getAttribute('data-line-number')) !== String(operation.rowLine) || !cell || cell.closest('tr') !== row || cell.closest('table') !== table) throw new Error('Saved Search Summary target is no longer current.');
    var registry = savedSearchDraftDataProperty(window, 'dropdowns');
    if (!registry || typeof registry !== 'object' || Object.keys(registry).length > 5000) throw new Error('Saved Search Summary controller is unavailable.');
    var controllers = Array.from(new Set(Object.keys(registry).map(function (key) { return savedSearchDraftDataProperty(registry, key); }))).filter(function (candidate) {
      return candidate && savedSearchDraftDataProperty(candidate, 'name') === normalizedName && savedSearchDraftDataProperty(candidate, 'inpt') === input;
    });
    if (controllers.length !== 1) throw new Error('Saved Search Summary controller is ambiguous.');
    var controller = controllers[0];
    if (!controller || typeof controller !== 'object' || controller.inpt !== input || controller.name !== normalizedName
      || typeof controller.setAndClose !== 'function' || !Array.isArray(controller.textArray) || controller.textArray.length < 1 || controller.textArray.length > 500) throw new Error('Saved Search Summary controller is unsupported.');
    var wantedLabel = operation.selection === 'group' ? 'Group' : '';
    var indexes = controller.textArray.map(function (text, index) { return typeof text === 'string' && visibleSummaryText(text) === wantedLabel ? index : -1; }).filter(function (index) { return index >= 0; });
    if (indexes.length !== 1) throw new Error('Saved Search Summary display label is unavailable or ambiguous.');
    var fingerprint = sha256Hex(JSON.stringify([input.id, normalizedName, form.id, table.id, row.id, operation.rowLine]));
    if (fingerprint !== operation.targetFingerprint) throw new Error('Saved Search Summary target fingerprint changed.');
    var buttons = Array.from(document.querySelectorAll('input#returnfields_addedit')).filter(function (button) {
      return button.form === form && button.isConnected && !button.disabled && /^(button|submit)$/i.test(normalizeValue(button.type))
        && normalizeValue(button.getAttribute('onclick')).replace(/\s/g, '') === 'returnfields_machine.doAddEdit();returnfalse;';
    });
    if (buttons.length !== 1) throw new Error('Saved Search Summary inline confirmation is unavailable or ambiguous.');
    var snapshot = savedSearchSummaryPublicSnapshot({ cell: cell, form: form, table: table }, input);
    if (sha256Hex(JSON.stringify(snapshot)) !== operation.baselineFingerprint) throw new Error('Saved Search Summary public baseline changed.');
    return { button: buttons[0], cell: cell, controller: controller, form: form, input: input, row: row, table: table, index: indexes[0], label: wantedLabel, normalizedName: normalizedName, snapshot: snapshot };
  }

  function assertSavedSearchSummaryTarget(operation, target) {
    assertDirectEnvelope(directEnvelope);
    if (!target.input.isConnected || target.input.ownerDocument !== document || target.input.form !== target.form || target.input.name !== operation.inputName
      || target.row.closest('table') !== target.table || target.input.closest('td[data-field-name="rfsummary"]') !== target.cell
      || target.controller.inpt !== target.input || target.controller.name !== target.normalizedName || document.getElementById(operation.inputId) !== target.input
      || document.getElementById(operation.formId) !== target.form || document.getElementById(operation.tableId) !== target.table || document.getElementById(operation.rowId) !== target.row) throw new Error('Saved Search Summary target changed.');
  }

  function runSavedSearchSummaryNativeApply(operation) {
    var started = false;
    try {
      assertSavedSearchSummaryOperation(operation);
      var target = resolveSavedSearchSummaryTarget(operation);
      assertSavedSearchSummaryTarget(operation, target);
      started = true;
      target.controller.setAndClose(target.index);
      assertSavedSearchSummaryTarget(operation, target);
      if (JSON.stringify(savedSearchSummaryPublicSnapshot(target, target.input)) !== JSON.stringify(savedSearchSummaryExpectedSnapshot(target.snapshot, target.row.id, target.label))) return savedSearchSummaryResult(operation, 'unknown', 0);
      if (visibleSummaryText(target.input.value) !== target.label) return savedSearchSummaryResult(operation, 'unknown', 0);
      if (target.button !== document.getElementById('returnfields_addedit')) return savedSearchSummaryResult(operation, 'unknown', 0);
      assertSavedSearchSummaryTarget(operation, target);
      target.button.click();
      var currentCell = target.row.querySelector('td[data-field-name="rfsummary"]');
      if (document.getElementById(operation.formId) !== target.form || document.getElementById(operation.tableId) !== target.table
        || document.getElementById(operation.rowId) !== target.row || currentCell !== target.cell || target.input.isConnected
        || visibleSummaryText(currentCell && currentCell.textContent) !== target.label
        || JSON.stringify(savedSearchSummaryPublicSnapshot(target, null)) !== JSON.stringify(savedSearchSummaryExpectedSnapshot(target.snapshot, target.row.id, target.label))) return savedSearchSummaryResult(operation, 'unknown', 0);
      return savedSearchSummaryResult(operation, 'committed-visible', 1);
    } catch (_error) {
      return savedSearchSummaryResult(operation, started ? 'unknown' : 'blocked', 0);
    }
  }

  var summaryPublicRowKeys = ['kind','featureId','selection','formId','tableId','rowId','rowLine','rowKey','baselineFingerprint','cohortFingerprint','batchFingerprint','auditPayloadHash','auditId','markerId','nonce','issuedAt','expiresAt','url'];
  var summaryPublicOwned = '[id^="nsp-"],[data-nsp-injected],[data-nsp-shadow-surface],[data-nsp-placement-slot],[data-nsp-field-id-badge="1"],[data-nsp-overlay-portal],[data-nsp-workbench],[data-nsp-command-center]';
  function summaryPublicVisible(node) { return node && !node.closest(summaryPublicOwned) && !savedSearchSummaryPubliclyExcluded(node); }
  function summaryPublicAvailable(node) { return summaryPublicVisible(node) && !node.closest('[disabled],[readonly],[aria-disabled="true"]'); }
  function summaryPublicText(node) {
    var text = '', count = 0;
    function walk(part) {
      if (++count > 5000) throw new Error('Public Summary cell node bound exceeded.');
      if (part.nodeType === 3) { text += part.textContent || ''; if (text.length > 10000) throw new Error('Public Summary text bound exceeded.'); return; }
      if (part.nodeType !== 1 || !summaryPublicVisible(part) || /^(INPUT|SELECT|TEXTAREA|SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(part.tagName)) return;
      Array.from(part.childNodes).forEach(walk);
    }
    walk(node); return visibleSummaryText(text);
  }
  function summaryPublicSnapshot(editing) {
    var forms = document.querySelectorAll('form[id="returnfields_form"]'), tables = document.querySelectorAll('table[id="returnfields_splits"]');
    if (forms.length !== 1 || tables.length !== 1) throw new Error('Public Summary owners are ambiguous.');
    var form = forms[0], table = tables[0], seen = new Set(), bytes = 0;
    if (!form.isConnected || !table.isConnected || table.closest('form') !== form || !summaryPublicAvailable(form) || !summaryPublicAvailable(table)) throw new Error('Public Summary owners unavailable.');
    var nodes = Array.from(table.querySelectorAll('tr[id^="returnfields_row_"]')).filter(function (row) { return row.closest('table') === table; });
    if (!nodes.length || nodes.length > 500 || new Set(nodes.map(function (row) { return row.id; })).size !== nodes.length) throw new Error('Public Summary cohort bound.');
    var rows = nodes.map(function (row) {
      var line = Number(row.getAttribute('data-line-number')), key = row.getAttribute('data-line-id') || '';
      if (row.closest('form') !== form || row.closest(summaryPublicOwned) || !Number.isInteger(line) || line < 1 || line > 500
        || row.getAttribute('data-line-number') !== String(line) || row.id !== 'returnfields_row_' + line
        || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(key) || seen.has(key)) throw new Error('Public Summary row identity.');
      seen.add(key);
      var cellNodes = Array.from(row.querySelectorAll('td')).filter(function (cell) { return cell.closest('tr') === row && cell.closest('table') === table; }), cellKeys = new Set();
      if (!cellNodes.length || cellNodes.length > 100) throw new Error('Public Summary cell bound.');
      var cells = cellNodes.map(function (cell, index) {
        var cellKey = cell.getAttribute('data-field-name') || 'cell:' + index;
        if (cellKeys.has(cellKey) || cell.closest(summaryPublicOwned) || (cell.hasAttribute('form') && cell.getAttribute('form') !== form.id)) throw new Error('Public Summary cell ownership.');
        cellKeys.add(cellKey);
        var displayed = summaryPublicVisible(cell), controls = Array.from(cell.querySelectorAll('input,select,textarea,[contenteditable]'));
        var editors = controls.filter(function (control) { return displayed && summaryPublicVisible(control)
          && !(control.tagName === 'INPUT' && /^(hidden|checkbox|radio)$/i.test(control.getAttribute('type') || 'text')); });
        var before = editing && editing.baseline.rows.find(function (item) { return item.key === key; });
        var prior = before && before.cells.find(function (item) { return item.value[0] === cellKey; });
        if (editors.length && (!editing || key !== editing.key || !prior || editors.length > 100
          || editors.some(function (control) { return !/^(INPUT|SELECT|TEXTAREA)$/.test(control.tagName) || control.form !== form || !cell.contains(control); }))) throw new Error('Public Summary pending editor.');
        var checks = controls.filter(function (control) { return displayed && control.tagName === 'INPUT'
          && /^(checkbox|radio)$/i.test(control.getAttribute('type') || '') && summaryPublicAvailable(control); });
        // Editors are opaque during this operation-owned phase. Their values
        // are never read; the complete committed public delta is checked at OK.
        var value = [cellKey, !displayed ? null : editors.length ? prior.value[1] : summaryPublicText(cell),
          checks.map(function (control) { return control.type.toLowerCase() + ':' + (control.checked ? '1' : '0'); }).join(',')];
        bytes += JSON.stringify(value).length; if (bytes > 1000000) throw new Error('Public Summary byte bound.');
        return { node: cell, checks: checks, editors: editors, value: value };
      });
      var field = cells.find(function (cell) { return cell.value[0] === 'rffield'; }), summary = cells.find(function (cell) { return cell.value[0] === 'rfsummary'; });
      if (!field || !summary) throw new Error('Public Summary field columns missing.');
      return { node: row, id: row.id, line: line, key: key, eligible: Boolean(summaryPublicAvailable(row) && summaryPublicAvailable(field.node) && summaryPublicAvailable(summary.node)), cells: cells };
    });
    var matrix = rows.map(function (row) { return [row.id,row.line,row.key,row.eligible,row.cells.map(function (cell) { return cell.value; })]; });
    return { form: form, table: table, rows: rows, matrix: matrix, fingerprint: sha256Hex(JSON.stringify(matrix)),
      cohortFingerprint: sha256Hex(JSON.stringify(matrix.map(function (row) { return [row[0],row[1],row[2],row[3],row[4].map(function (cell) { return cell[0]; })]; }))) };
  }
  function sameSummaryPublicRefs(before, after) {
    return before.form === after.form && before.table === after.table && before.fingerprint === after.fingerprint
      && before.rows.length === after.rows.length && before.rows.every(function (row, index) {
        var next = after.rows[index]; return row.node === next.node && row.cells.length === next.cells.length && row.cells.every(function (cell, column) {
          var target = next.cells[column]; return cell.node === target.node && cell.checks.length === target.checks.length && cell.checks.every(function (check, i) { return check === target.checks[i]; });
        });
      });
  }
  function assertSummaryPublicRow(operation) {
    assertDirectEnvelope(directEnvelope);
    if (!hasExactKeys(operation, summaryPublicRowKeys, []) || operation.kind !== 'savedSearchSummaryPublicRowApply'
      || operation.featureId !== 'saved-search-summary-mass-setter' || !['group','none'].includes(operation.selection)
      || operation.formId !== 'returnfields_form' || operation.tableId !== 'returnfields_splits'
      || !Number.isInteger(operation.rowLine) || operation.rowLine < 1 || operation.rowLine > 500 || operation.rowId !== 'returnfields_row_' + operation.rowLine
      || typeof operation.rowKey !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(operation.rowKey)
      || ['baselineFingerprint','cohortFingerprint','batchFingerprint','auditPayloadHash'].some(function (key) { return typeof operation[key] !== 'string' || !/^[a-f0-9]{64}$/.test(operation[key]); })
      || typeof operation.auditId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(operation.auditId)
      || typeof operation.markerId !== 'string' || !/^nsp-summary-public-row-[A-Za-z0-9-]{1,100}$/.test(operation.markerId)
      || typeof operation.nonce !== 'string' || !/^nsp-summary-row-[A-Za-z0-9-]{1,100}$/.test(operation.nonce)
      || !Number.isInteger(operation.issuedAt) || !Number.isInteger(operation.expiresAt) || operation.issuedAt > Date.now() || Date.now() >= operation.expiresAt
      || operation.expiresAt <= operation.issuedAt || operation.expiresAt - operation.issuedAt > 5000
      || typeof operation.url !== 'string' || operation.url.length > 4096) throw new Error('Invalid public Summary operation.');
    var requested = new URL(operation.url);
    if (requested.protocol !== 'https:' || requested.username || requested.password || requested.port || requested.pathname !== '/app/common/search/search.nl'
      || requested.href !== window.location.href) throw new Error('Public Summary route changed.');
  }
  function summaryPublicOwner() {
    var owner = savedSearchDraftDataProperty(window, 'returnfields_machine'), method = owner && savedSearchDraftDataProperty(owner, 'doAddEdit');
    var machines = savedSearchDraftDataProperty(window, 'machines'), registered = machines && savedSearchDraftDataProperty(machines, 'returnfields');
    if (!owner || typeof owner !== 'object' || typeof method !== 'function' || (registered !== undefined && registered !== owner)) throw new Error('Public Summary native owner unavailable or conflicting.');
    return { owner: owner, method: method };
  }
  function runSavedSearchSummaryPublicRow(operation) {
    var started = false, observer, phase = 'initial', badHistory = false, totalRecords = 0;
    function result(outcome, receipt) {
      var value = { kind: 'savedSearchSummaryPublicRowApply', selection: operation.selection, outcome: outcome, affectedCount: outcome === 'committed-visible' ? 1 : 0 };
      if (receipt) { value.displayLabel = operation.selection === 'group' ? 'Group' : ''; value.receipt = receipt; } return value;
    }
    try {
      assertSummaryPublicRow(operation);
      var baseline = summaryPublicSnapshot(), row = baseline.rows.find(function (item) { return item.key === operation.rowKey && item.id === operation.rowId && item.line === operation.rowLine && item.eligible; });
      if (!row || baseline.fingerprint !== operation.baselineFingerprint || baseline.cohortFingerprint !== operation.cohortFingerprint) throw new Error('Public Summary baseline changed.');
      var owner = summaryPublicOwner(), markers = document.querySelectorAll('[id="' + operation.markerId + '"]');
      if (markers.length !== 1 || markers[0].tagName !== 'SPAN' || !markers[0].hidden || markers[0].getAttribute('data-nsp-injected') !== '1' || markers[0].parentElement !== baseline.form) throw new Error('Public Summary marker unavailable.');
      var marker = markers[0], chain = [], cursor = baseline.table;
      while (cursor) { if (chain.length >= 32) throw new Error('Public Summary owner depth.'); chain.push([cursor,cursor.parentNode]); cursor = cursor.parentNode; }
      var protectedNodes = chain.map(function (pair) { return pair[0]; }).concat([marker]);
      var expected = JSON.parse(JSON.stringify(baseline.matrix)), target = expected.find(function (item) { return item[2] === operation.rowKey; });
      target[4].find(function (cell) { return cell[0] === 'rfsummary'; })[1] = operation.selection === 'group' ? 'Group' : '';
      var expectedFingerprint = sha256Hex(JSON.stringify(expected));
      var requestHash = sha256Hex(JSON.stringify(summaryPublicRowKeys.map(function (key) { return operation[key]; })));
      function records(items) {
        if (items.length > 2000 || (totalRecords += items.length) > 10000) badHistory = true;
        items.forEach(function (item) {
          if (item.type === 'childList' && Array.from(item.removedNodes).some(function (removed) { return protectedNodes.includes(removed)
            || (removed.nodeType === 1 && protectedNodes.some(function (node) { return removed.contains(node); })); })) badHistory = true;
          var element = item.target.nodeType === 1 ? item.target : item.target.parentElement, own = element && element.closest(summaryPublicOwned);
          var changes = item.type === 'childList' ? Array.from(item.addedNodes).concat(Array.from(item.removedNodes)) : [];
          var ownOnly = changes.length && changes.every(function (node) { return node.nodeType === 1 && node !== marker && node.matches(summaryPublicOwned) && !node.matches('form,table,tr,td,th'); });
          if ((own && own !== marker && !own.matches('form,table,tr,td,th')) || ownOnly) return;
          if (item.target === marker || (item.type === 'attributes' && protectedNodes.includes(item.target)) || phase !== 'native') badHistory = true;
        });
      }
      observer = new MutationObserver(records); observer.observe(baseline.table, { childList: true, subtree: true, attributes: true, characterData: true });
      chain.slice(1).forEach(function (pair) { observer.observe(pair[0], { childList: true, attributes: pair[0].nodeType === 1 }); });
      function current() {
        records(observer.takeRecords()); assertSummaryPublicRow(operation);
        var nextOwner = summaryPublicOwner();
        if (badHistory || !marker.isConnected || marker.parentElement !== baseline.form || document.querySelectorAll('[id="' + operation.markerId + '"]').length !== 1
          || document.getElementById(operation.markerId) !== marker || chain.some(function (pair) { return pair[0].parentNode !== pair[1]; })
          || nextOwner.owner !== owner.owner || nextOwner.method !== owner.method) throw new Error('Public Summary owner or history changed.');
      }
      function notify(detail) {
        current(); var event = new CustomEvent('nsp-saved-search-summary-public-row', { cancelable: true, detail: JSON.stringify(detail) });
        if (marker.dispatchEvent(event) !== false || !event.defaultPrevented) throw new Error('Public Summary witness did not acknowledge.'); current();
      }
      notify({ phase: 'before-activate', requestHash: requestHash });
      if (!sameSummaryPublicRefs(baseline, summaryPublicSnapshot())) throw new Error('Public Summary initial references changed.');
      phase = 'native'; started = true;
      row.cells.find(function (cell) { return cell.value[0] === 'rfsummary'; }).node.click();
      current();
      var editing = { baseline: baseline, key: operation.rowKey }, active = summaryPublicSnapshot(editing);
      if (active.form !== baseline.form || active.table !== baseline.table || active.fingerprint !== baseline.fingerprint) throw new Error('Public Summary activation delta.');
      var activeRow = active.rows.find(function (item) { return item.key === operation.rowKey; }), summaryCell = activeRow.cells.find(function (cell) { return cell.value[0] === 'rfsummary'; });
      if (summaryCell.editors.length !== 1) throw new Error('Public Summary active control is ambiguous.');
      var input = summaryCell.editors[0];
      if (input.tagName !== 'INPUT' || input.type !== 'text' || !/^inpt_rfsummary_[1-9]\d{0,2}$/.test(input.id) || input.name !== 'inpt_rfsummary'
        || input.form !== baseline.form || input.disabled || input.readOnly || !summaryPublicAvailable(input)
        || document.querySelectorAll('[id="' + input.id + '"]').length !== 1 || document.getElementById(input.id) !== input) throw new Error('Public Summary active control is unavailable.');
      var registry = savedSearchDraftDataProperty(window, 'dropdowns');
      if (!registry || typeof registry !== 'object' || Object.keys(registry).length > 5000) throw new Error('Public Summary controller registry.');
      var controllers = Array.from(new Set(Object.keys(registry).map(function (key) { return savedSearchDraftDataProperty(registry, key); }))).filter(function (candidate) {
        return candidate && savedSearchDraftDataProperty(candidate, 'name') === 'rfsummary' && savedSearchDraftDataProperty(candidate, 'inpt') === input;
      });
      if (controllers.length !== 1) throw new Error('Public Summary controller ambiguity.');
      var controller = controllers[0], setter = savedSearchDraftDataProperty(controller, 'setAndClose'), labels = savedSearchDraftDataProperty(controller, 'textArray');
      if (typeof setter !== 'function' || !Array.isArray(labels) || !labels.length || labels.length > 500 || labels.some(function (label) { return typeof label !== 'string'; })) throw new Error('Public Summary visible labels unavailable.');
      var labelSnapshot = labels.slice(), wanted = operation.selection === 'group' ? 'Group' : '';
      var indexes = labels.map(function (label, index) { return visibleSummaryText(label) === wanted ? index : -1; }).filter(function (index) { return index >= 0; });
      var buttons = Array.from(document.querySelectorAll('input[id="returnfields_addedit"]')).filter(function (button) { return button.form === baseline.form && button.isConnected
        && !button.disabled && /^(button|submit)$/i.test(button.type) && summaryPublicAvailable(button)
        && normalizeValue(button.getAttribute('onclick')).replace(/\s/g, '') === 'returnfields_machine.doAddEdit();returnfalse;'; });
      if (indexes.length !== 1 || buttons.length !== 1 || document.querySelectorAll('[id="returnfields_addedit"]').length !== 1) throw new Error('Public Summary option or confirmation ambiguity.');
      var button = buttons[0];
      function activeCurrent() {
        current(); var snapshot = summaryPublicSnapshot(editing);
        var registeredControllers = Object.keys(registry).length > 5000 ? [] : Array.from(new Set(Object.keys(registry).map(function (key) { return savedSearchDraftDataProperty(registry, key); }))).filter(function (candidate) {
          return candidate && savedSearchDraftDataProperty(candidate, 'name') === 'rfsummary' && savedSearchDraftDataProperty(candidate, 'inpt') === input;
        });
        if (!sameSummaryPublicRefs(active, snapshot) || snapshot.rows.some(function (item, i) { return item.cells.some(function (cell, j) {
          var original = active.rows[i].cells[j]; return cell.editors.length !== original.editors.length || cell.editors.some(function (control, k) { return control !== original.editors[k]; });
        }); }) || registeredControllers.length !== 1 || registeredControllers[0] !== controller
          || savedSearchDraftDataProperty(window, 'dropdowns') !== registry || savedSearchDraftDataProperty(controller, 'setAndClose') !== setter
          || savedSearchDraftDataProperty(controller, 'inpt') !== input || savedSearchDraftDataProperty(controller, 'name') !== 'rfsummary'
          || savedSearchDraftDataProperty(controller, 'textArray') !== labels || JSON.stringify(labels) !== JSON.stringify(labelSnapshot)
          || input.type !== 'text' || input.name !== 'inpt_rfsummary' || input.form !== baseline.form || !/^inpt_rfsummary_[1-9]\d{0,2}$/.test(input.id)
          || document.querySelectorAll('[id="' + input.id + '"]').length !== 1 || document.getElementById(input.id) !== input
          || document.querySelectorAll('[id="returnfields_addedit"]').length !== 1 || document.getElementById('returnfields_addedit') !== button
          || button.form !== baseline.form || !/^(button|submit)$/i.test(button.type) || !summaryPublicAvailable(button)
          || normalizeValue(button.getAttribute('onclick')).replace(/\s/g, '') !== 'returnfields_machine.doAddEdit();returnfalse;'
          || !button.isConnected || button.disabled || input.disabled || input.readOnly || !summaryPublicAvailable(input)) throw new Error('Public Summary active bindings changed.');
      }
      notify({ phase: 'continue', requestHash: requestHash }); activeCurrent();
      setter.call(controller, indexes[0]); activeCurrent();
      notify({ phase: 'continue', requestHash: requestHash }); activeCurrent();
      button.click(); current();
      var final = summaryPublicSnapshot();
      if (final.form !== baseline.form || final.table !== baseline.table || final.fingerprint !== expectedFingerprint || final.cohortFingerprint !== operation.cohortFingerprint) throw new Error('Public Summary final delta.');
      var receipt = { auditId: operation.auditId, nonce: operation.nonce, markerId: operation.markerId, requestHash: requestHash, rowKey: operation.rowKey,
        beforeFingerprint: operation.baselineFingerprint, cohortFingerprint: operation.cohortFingerprint, finalFingerprint: final.fingerprint };
      records(observer.takeRecords()); phase = 'final'; notify({ phase: 'final', receipt: receipt });
      if (!sameSummaryPublicRefs(final, summaryPublicSnapshot())) throw new Error('Public Summary final references changed.');
      current(); return result('committed-visible', receipt);
    } catch (_error) { return result(started ? 'unknown' : 'blocked'); }
    finally { if (observer) observer.disconnect(); }
  }

  function savedSearchLineContains(line, fieldValue) {
    if (typeof line === 'string') return line === fieldValue || line.split('\u0001').indexOf(fieldValue) >= 0;
    return Array.isArray(line) && line.some(function (value) { return savedSearchLineContains(value, fieldValue); });
  }

  function resolveSavedSearchDraftLifetime(markerId) {
    var matches = Array.from(document.querySelectorAll('[id]')).filter(function (element) { return element.id === markerId; });
    if (matches.length !== 1 || !matches[0].isConnected || matches[0].ownerDocument !== document
      || !matches[0].hasAttribute('data-nsp-draft-lifetime')) throw new Error('Saved Search draft action was revoked.');
    return matches[0];
  }

  // Bounded removal codec: same factory as CONTENT; no persistent page handler.
/** One-shot public DOM transition witness. Matching clones do not prove their
 * author, listeners, expandos or off-tree history. MAIN/intrinsics are trusted.
 * The self-contained factory is mirrored in the packaged MAIN receiver. */
function createSavedSearchRemovalTransition(table, candidate, hash, attempt) {
    let firstReason;
    let startObserved = false;
    const remember = (reason) => { firstReason ??= reason; };
    const checked = (value, reason) => { if (!value)
        remember(reason); return value; };
    const doc = table.ownerDocument;
    const apply = Reflect.apply;
    const byteLength = (value) => new TextEncoder().encode(value).length;
    const owned = '[data-nsp-injected],[data-nsp-shadow-surface],[data-nsp-placement-slot],[data-nsp-field-id-badge="1"]';
    const excluded = (node) => node instanceof Element && node.matches(owned) && !node.matches('td,th,tr,table');
    const ignored = (record) => {
        const element = record.target instanceof Element ? record.target : record.target.parentElement;
        const root = element?.closest(owned);
        if (root && !root.matches('td,th,tr,table'))
            return true;
        if (record.type === 'attributes' && ['class', 'style', 'data-nsp-field-highlight'].includes(record.attributeName ?? ''))
            return true;
        const changes = [...record.addedNodes, ...record.removedNodes];
        return record.type === 'childList' && changes.length > 0 && changes.every(excluded);
    };
    const children = (node) => Array.from(node.childNodes).filter(node => !excluded(node));
    const markup = (node) => {
        if (!(node instanceof Element))
            return JSON.stringify([node.nodeType, node.nodeValue]);
        const clone = node.cloneNode(true);
        clone.querySelectorAll(owned).forEach(node => { if (!node.matches('td,th,tr,table'))
            node.remove(); });
        for (const element of [clone, ...clone.querySelectorAll('*')]) {
            element.removeAttribute('class');
            element.removeAttribute('style');
            element.removeAttribute('data-nsp-field-highlight');
        }
        return clone.outerHTML;
    };
    const rows = Array.from(table.querySelectorAll('tr[id^="returnfields_row_"]'));
    if (!rows.length || rows.length > 500 || rows.at(-1) !== candidate || candidate.closest('table') !== table
        || rows.some((row, i) => row.id !== `returnfields_row_${i + 1}` || row.getAttribute('data-line-number') !== String(i + 1)
            || row.querySelector('input,select,textarea,[contenteditable]') || row.closest('table') !== table))
        throw Error('Unsupported removal cohort');
    const keys = rows.map(row => row.getAttribute('data-line-id'));
    if (keys.some(key => !key || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key)) || new Set(keys).size !== keys.length)
        throw Error('Ambiguous removal keys');
    const tuples = rows.map((row, i) => [row.id, keys[i], markup(row)]);
    if (tuples.some(tuple => byteLength(tuple[2]) > 100000) || byteLength(JSON.stringify(tuples)) > 1000000)
        throw Error('Removal markup bounds');
    const ancestors = [];
    for (let node = table; node; node = node.parentNode) {
        if (ancestors.length >= 64)
            throw Error('Removal ancestry bounds');
        ancestors.push({ node, parent: node.parentNode });
    }
    const tokens = new Map();
    const initialChildren = new Map();
    const snapshots = new Map();
    let snapshotBytes = 0, propertyBytes = 0;
    let observeRow;
    const redrawParents = new Set();
    rows.forEach(row => { for (let node = row.parentNode; node; node = node.parentNode) {
        redrawParents.add(node);
        if (node === table)
            break;
    } });
    const register = (node, token) => {
        if (tokens.has(node) || tokens.size >= 10000)
            throw Error('Removal token alias/bounds');
        const value = markup(node);
        snapshotBytes += byteLength(value);
        if (snapshotBytes + propertyBytes > 1000000)
            throw Error('Removal snapshot byte bounds');
        tokens.set(node, token);
        snapshots.set(node, value);
        initialChildren.set(node, children(node));
        if (node instanceof HTMLTableRowElement)
            observeRow?.(node);
        children(node).forEach((child, i) => register(child, `${token}/${i}`));
    };
    register(table, 'I0');
    ancestors.slice(1).forEach((entry, i) => { tokens.set(entry.node, `A${i}`); });
    // Count the exact JSON UTF-8 spelling before allocating/conserving it. This
    // includes escaped controls/lone surrogates and uses constant extra memory.
    const quotedBytes = (value, limit) => {
        let bytes = 2;
        for (const char of value) {
            const code = char.codePointAt(0);
            bytes += code === 34 || code === 92 ? 2 : code < 32 ? ([8, 9, 10, 12, 13].includes(code) ? 2 : 6)
                : code >= 0xd800 && code <= 0xdfff ? 6 : code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
            if (bytes > limit) {
                remember('limits');
                throw Error('Removal control byte bounds');
            }
        }
        if (bytes > limit) {
            remember('limits');
            throw Error('Removal control byte bounds');
        }
        return bytes;
    };
    const controlState = (node, budget) => {
        const remaining = 1000000 - snapshotBytes - budget.bytes;
        const value = node.value;
        if (typeof value !== 'string') {
            remember('control-state');
            throw Error('Unsupported removal control state');
        }
        let bytes = 5 + quotedBytes(value, remaining); // Outer brackets and 3 commas.
        const checked = 'checked' in node ? node.checked : null, disabled = node.disabled;
        if (checked !== null && typeof checked !== 'boolean' || typeof disabled !== 'boolean') {
            remember('control-state');
            throw Error('Unsupported removal control state');
        }
        bytes += checked === null || checked ? 4 : 5;
        bytes += disabled ? 4 : 5;
        let selected = null;
        if (node instanceof HTMLSelectElement) {
            if (node.options.length > 10000) {
                remember('limits');
                throw Error('Removal control byte bounds');
            }
            bytes += 2;
            selected = [];
            for (let index = 0; index < node.options.length; index++) {
                const state = node.options[index].selected;
                if (typeof state !== 'boolean') {
                    remember('control-state');
                    throw Error('Unsupported removal control state');
                }
                bytes += (index ? 1 : 0) + (state ? 4 : 5);
                if (bytes > remaining) {
                    remember('limits');
                    throw Error('Removal control byte bounds');
                }
                selected.push(state);
            }
        }
        else
            bytes += 4;
        if (bytes > remaining) {
            remember('limits');
            throw Error('Removal control byte bounds');
        }
        budget.bytes += bytes;
        return JSON.stringify([value, checked, disabled, selected]);
    };
    const propertyBudget = { bytes: 0 };
    const controls = Array.from(table.querySelectorAll('input,select,textarea'))
        .filter(control => { const root = control.closest(owned); return !root || root.matches('td,th,tr,table'); })
        .map(control => ({ node: control, state: controlState(control, propertyBudget) }));
    propertyBytes = propertyBudget.bytes;
    const ancestorState = ancestors.map(entry => entry.node instanceof Element ? [entry.node.tagName, entry.node.id, entry.node.getAttribute('name'), entry.node.getAttribute('form')] : [entry.node.nodeType]);
    const commitment = JSON.stringify([markup(table), controls.map(entry => entry.state), ancestorState]);
    if (byteLength(commitment) > 1000000)
        throw Error('Removal control byte bounds');
    const plan = Object.freeze({ v: 1, profile: 'related-append-last', attempt, domHash: hash(commitment), candidateKey: keys.at(-1) });
    const entries = [];
    let phase = 'strict', bad = false, accepted = false, consumed = false, fresh = 0, acceptedLength = -1;
    let finalRows = [];
    const relevant = (record) => {
        if (ignored(record))
            return false;
        if (tokens.has(record.target) && !ancestors.slice(1).some(entry => entry.node === record.target))
            return true;
        if (record.target === table || table.contains(record.target))
            return true;
        if (ancestors.some(entry => entry.node === record.target) && record.type === 'attributes')
            return true;
        if (ancestors.slice(1).some(entry => entry.node === record.target))
            return [...record.removedNodes, ...record.addedNodes].some(node => ancestors.some(entry => node === entry.node || node instanceof Element && node.contains(entry.node)));
        // The only other registrations are the table subtree, including transient
        // detached descendants. Do not filter them by their final connectivity.
        return true;
    };
    const append = (records, tag) => {
        for (const record of records)
            if (relevant(record)) {
                if (entries.length >= 2000) {
                    remember('limits');
                    bad = true;
                    break;
                }
                // Coverage only, not admission/tokenization. Retain intermediate rows at
                // capture time, before transient registrations expire or transport returns.
                for (const node of [...record.addedNodes, ...record.removedNodes]) {
                    if (node instanceof HTMLTableRowElement)
                        observeRow(node);
                    if (node instanceof Element) {
                        const descendants = node.querySelectorAll('tr');
                        if (descendants.length > 1500) {
                            remember('limits');
                            bad = true;
                            break;
                        }
                        descendants.forEach(row => observeRow(row));
                    }
                    if (bad)
                        break;
                }
                if (bad)
                    break;
                entries.push({ phase: tag, record });
                if (tag === 'strict' || accepted) {
                    remember('history');
                    bad = true;
                }
            }
    };
    const observer = new MutationObserver(records => append(records, phase));
    const subtreeOptions = { childList: true, subtree: true, attributes: true, attributeOldValue: true, characterData: true, characterDataOldValue: true };
    observer.observe(table, subtreeOptions);
    // Retain strict audit coverage even after transient subtree registrations end.
    const watchedRows = new Set();
    observeRow = node => {
        if (watchedRows.has(node))
            return;
        // 500 original + at most two 499-survivor incarnations in this profile.
        if (watchedRows.size >= 1500) {
            remember('limits');
            bad = true;
            return;
        }
        observer.observe(node, subtreeOptions);
        watchedRows.add(node);
    };
    rows.forEach(observeRow);
    ancestors.slice(1).forEach(entry => observer.observe(entry.node, { childList: true, attributes: true, attributeOldValue: true, characterData: true, characterDataOldValue: true }));
    const onInput = () => { remember('history'); bad = true; };
    table.addEventListener('input', onInput, true);
    table.addEventListener('change', onInput, true);
    const drain = (tag = phase) => append(observer.takeRecords(), tag);
    const current = () => {
        drain();
        let valid = false;
        const readBudget = { bytes: 0 };
        try {
            valid = checked(ancestors.every(entry => entry.node.parentNode === entry.parent), 'lifecycle')
                && checked(table.isConnected && doc.getElementById(table.id) === table, 'lifecycle')
                && checked(controls.every(entry => controlState(entry.node, readBudget) === entry.state), 'control-state')
                && checked(!accepted || (Array.from(table.querySelectorAll('tr[id^="returnfields_row_"]')).every((row, index) => row === finalRows[index])
                    && table.querySelectorAll('tr[id^="returnfields_row_"]').length === finalRows.length
                    && [...snapshots].every(([node, value]) => redrawParents.has(node) || markup(node) === value)), 'history');
        }
        catch {
            remember('unknown');
            bad = true;
        }
        // Property getters above run strictly; drain their records before authority.
        drain();
        return valid && !bad && (!accepted || entries.length === acceptedLength);
    };
    const transcript = (phases) => {
        drain();
        if (!current() || phases && phases.length !== entries.length)
            throw Error('Removal history differs');
        const virtual = new Map([...initialChildren].map(([node, nodes]) => [node, [...nodes]]));
        const currentRows = new Map(rows.map((row, i) => [keys[i], row]));
        const counts = new Map();
        let removed = 0;
        const result = ['pre', 'delete', 'gap', 'build', 'post'].map(phase => ({ phase, records: [] }));
        const token = (node) => { if (!node)
            return null; const value = tokens.get(node); if (!value)
            throw Error('Unknown removal anchor'); return value; };
        entries.forEach((entry, i) => {
            const tag = phases?.[i] ?? entry.phase, record = entry.record;
            if (!['delete', 'build'].includes(tag) || record.type !== 'childList' || !virtual.has(record.target))
                throw Error('Strict removal history');
            const old = [...record.removedNodes].filter(node => !excluded(node));
            const added = [...record.addedNodes].filter(node => !excluded(node));
            if (!old.length || tag === 'delete' && (old.length !== 1 || added.length > 1))
                throw Error('Unsupported removal batch');
            const oldKeys = old.map(node => {
                const slot = rows.findIndex(row => currentRows.get(row.getAttribute('data-line-id')) === node);
                if (slot < 0 || markup(node) !== tuples[slot][2])
                    throw Error('Unsealed removal row');
                const key = keys[slot];
                if (node === candidate) {
                    if (++removed !== 1)
                        throw Error('Candidate repeated');
                }
                else {
                    const countKey = `${tag}:${key}`;
                    const count = (counts.get(countKey) ?? 0) + 1;
                    counts.set(countKey, count);
                    if (count > 1)
                        throw Error('Repeated survivor transition');
                }
                return key;
            });
            const expected = oldKeys.filter(key => key !== plan.candidateKey);
            if (added.length !== expected.length)
                throw Error('Removal not bijective');
            added.forEach((node, index) => {
                const slot = keys.indexOf(expected[index]);
                if (!(node instanceof HTMLTableRowElement) || node.getAttribute('data-line-id') !== expected[index] || markup(node) !== tuples[slot][2]
                    || tokens.has(node))
                    throw Error('Unexpected removal incarnation');
                register(node, `R${fresh++}`);
                currentRows.set(expected[index], node);
            });
            if (oldKeys.includes(plan.candidateKey))
                currentRows.delete(plan.candidateKey);
            const state = virtual.get(record.target);
            const index = record.previousSibling ? state.indexOf(record.previousSibling) + 1 : 0;
            if (record.previousSibling && index === 0 || old.some((node, offset) => state[index + offset] !== node)
                || (state[index + old.length] ?? null) !== record.nextSibling)
                throw Error('Uncertain removal anchors');
            const canonical = ['C', token(record.target), token(record.previousSibling), token(record.nextSibling), old.map(token), added.map(token)];
            state.splice(index, old.length, ...added);
            result.find(segment => segment.phase === tag).records.push(canonical);
        });
        if (removed !== 1 || candidate.isConnected || currentRows.size !== rows.length - 1
            || [...virtual].some(([node, state]) => node.isConnected && JSON.stringify(state.map(token)) !== JSON.stringify(children(node).map(token)))
            || [...snapshots].some(([node, value]) => !redrawParents.has(node) && markup(node) !== value))
            throw Error('Removal final continuity');
        if (byteLength(JSON.stringify(result)) > 1000000)
            throw Error('Removal transcript bounds');
        return result;
    };
    return { plan,
        start() {
            startObserved = true;
            if (consumed) {
                remember('consumed');
                return false;
            }
            if (!current())
                return false;
            if (entries.length) {
                remember('entry');
                return false;
            }
            consumed = true;
            phase = 'pending';
            return true;
        },
        getStartReason() { return startObserved ? firstReason ?? 'none' : 'not-observed'; },
        strict() { drain('strict'); if (!current())
            throw Error('Removal strict gap changed'); },
        invoke(tag, fn, receiver, args, certify) {
            drain('strict');
            if (!current())
                throw Error('Removal pre-call changed');
            certify?.();
            drain('strict');
            if (bad)
                throw Error('Removal passive certificate changed');
            phase = tag;
            try {
                return apply(fn, receiver, args);
            }
            finally {
                phase = 'strict';
                drain(tag);
            }
        },
        transcript,
        accept(segments) {
            if (accepted || !consumed)
                return false;
            try {
                const phases = segments.flatMap(segment => segment.records.map(() => segment.phase));
                if (JSON.stringify(transcript(phases)) !== JSON.stringify(segments))
                    return false;
                finalRows = Array.from(table.querySelectorAll('tr[id^="returnfields_row_"]'));
                accepted = true;
                acceptedLength = entries.length;
                phase = 'strict';
                return current();
            }
            catch {
                remember('unknown');
                bad = true;
                return false;
            }
        },
        isCurrent: current,
        isAccepted: () => accepted,
        dispose() { drain(); observer.disconnect(); watchedRows.clear(); table.removeEventListener('input', onInput, true); table.removeEventListener('change', onInput, true); }, };
}

  async function runSavedSearchDraft(operation) {
    var removalTransition;
    var apply = operation.kind === 'savedSearchDraftApply';
    var started = false;
    var affected = 0;
    var continuityLost = false;
    var diagnostic = { code: 'receiver-route', contractValid: false };
    try {
      assertSavedSearchDraftOperation(operation, diagnostic);
      diagnostic.code = 'receiver-continuity';
      var lifetimeDocument = document;
      var lifetimeRoot = document.documentElement;
      var lifetimeMarker = apply ? resolveSavedSearchDraftLifetime(operation.cancelMarkerId) : null;
      // This is a revocation probe, not permission: enabled-feature, sender,
      // audit and schema validation still belong to the typed transport.
      // Hostile MAIN code can intercept DOM events; no new security boundary.
      var probeOriginalOwner = function () {
        var probe = new Event('nsp-saved-search-draft-current', { cancelable: true, bubbles: false, composed: false });
        if (lifetimeMarker.dispatchEvent(probe) !== false || !probe.defaultPrevented) {
          var ownershipError = new Error('Saved Search original form ownership could not be verified.');
          ownershipError.savedSearchOwnershipChanged = true;
          throw ownershipError;
        }
      };
      var assertLifetime = function () {
        if (apply && (document.documentElement !== lifetimeRoot
          || resolveSavedSearchDraftLifetime(operation.cancelMarkerId) !== lifetimeMarker)) {
          throw new Error('Saved Search draft action was revoked.');
        }
        if (apply) probeOriginalOwner();
      };
      var snapshot = captureSavedSearchDraft(operation, diagnostic);
      var target = snapshot.target;
      var assertStillBound = function (allowControllerSuccessor) {
        var previousStage = diagnostic.code;
        diagnostic.code = 'receiver-continuity';
        try {
          certifySavedSearchDraftBinding(operation, target, lifetimeMarker, allowControllerSuccessor);
          var metadata = allowControllerSuccessor ? null : readSavedSearchDraftMetadata(operation, target);
          assertLifetime();
          // The probe and metadata may execute ordinary page callbacks. The
          // final shared certificate performs no SDK accessor/callback reads.
          certifySavedSearchDraftBinding(operation, target, lifetimeMarker, allowControllerSuccessor, metadata);
          diagnostic.code = previousStage;
        } catch (_bindingError) {
          continuityLost = true;
          throw new Error('Saved Search original binding could not be verified.');
        }
      };
      assertStillBound();
      var related;
      if (operation.joinId !== undefined) {
        diagnostic.code = 'receiver-catalogue';
        related = await readSavedSearchRelatedOption(operation, snapshot, assertStillBound);
        assertStillBound();
        var refreshed = captureSavedSearchDraft(operation, diagnostic);
        if (refreshed.target.input !== snapshot.target.input || refreshed.target.dropdown !== snapshot.target.dropdown
          || refreshed.target.form !== target.form || refreshed.target.formAttribute !== target.formAttribute
          || refreshed.target.hidden !== target.hidden || refreshed.target.machine !== snapshot.target.machine || refreshed.hash !== snapshot.hash) throw new Error('Saved Search draft changed during catalogue reading.');
        snapshot = refreshed;
      }
      var hash = sha256Hex(JSON.stringify([snapshot.hash, related || null]));
      if (!apply) return { kind: 'savedSearchDraftSnapshot', action: operation.action, hash: hash };
      if (hash !== operation.expectedHash) return savedSearchApplyResult(operation, 'blocked', 0, undefined, 'receiver-hash');
      // No await occurs between this final expiry/target guard and first mutation.
      assertSavedSearchDraftOperation(operation);
      assertStillBound();
      diagnostic.code = 'receiver-mutation';
      var fieldValue = operation.fieldValues && operation.fieldValues[0];
      if (target.native) {
        started = true;
        if (operation.action === 'selectMany') {
          Array.from(target.input.options).forEach(function (option) { option.selected = operation.fieldValues.indexOf(option.value) >= 0; });
        } else target.input.value = fieldValue;
        target.input.dispatchEvent(new Event('input', { bubbles: true }));
        // Native callbacks may navigate or replace a same-ID control. Never
        // dispatch the second event into the old document in that situation.
        assertStillBound();
        target.input.dispatchEvent(new Event('change', { bubbles: true }));
        assertStillBound();
        if (!target.input.isConnected || document.getElementById(operation.inputId) !== target.input) return savedSearchApplyResult(operation, 'unknown', 0);
        var selected = Array.from(target.input.selectedOptions).map(function (option) { return option.value; }).sort();
        var desired = operation.fieldValues.slice().sort();
        return savedSearchApplyResult(operation, JSON.stringify(selected) === JSON.stringify(desired) ? 'applied' : 'unknown',
          JSON.stringify(selected) === JSON.stringify(desired) ? desired.length : 0);
      }
      if (operation.action === 'select') {
        var index = savedSearchOptionIndex(target.dropdown, fieldValue);
        assertStillBound();
        started = true;
        target.dropdown.setAndClose(index);
        assertStillBound(operation.dropdownName === 'filterfilter');
        // Criteria may now open a native value dialog or replace the controller.
        // Acceptance by that flow is delegation, not a proved completed write.
        return savedSearchApplyResult(operation, 'delegated', 0);
      }
      var machine = target.machine;
      var before = snapshot.state.machine;
      if (operation.action === 'add') {
        var insertLine = before.active;
        if (related) {
          started = true;
          window.setRfType(fieldValue, '');
          assertStillBound();
          var optionIndex = target.dropdown.valueArray.findIndex(function (value) { return String(value) === fieldValue; });
          if (optionIndex < 0) {
            var joinIndex = savedSearchOptionIndex(target.dropdown, operation.joinId);
            assertStillBound();
            target.dropdown.addOption(related.label, fieldValue, joinIndex + 1);
          }
          assertStillBound();
          var relatedIndex = savedSearchOptionIndex(target.dropdown, fieldValue);
          assertStillBound();
          target.dropdown.setAndClose(relatedIndex);
          assertStillBound();
          var afterJoin = savedSearchMachineState(machine, { remaining: 1000000 });
          assertStillBound();
          if (JSON.stringify(afterJoin.lines) !== JSON.stringify(before.lines) || afterJoin.active !== before.active) return savedSearchApplyResult(operation, 'unknown', 0);
        }
        started = true;
        machine.clearline(true);
        assertStillBound();
        machine.insertdata(fieldValue, insertLine);
        assertStillBound();
        var added = savedSearchMachineState(machine, { remaining: 1000000 }, true);
        assertStillBound();
        var withoutNew = added.lines.slice();
        var inserted = withoutNew.splice(insertLine - 1, 1)[0];
        if (added.count !== before.count + 1 || JSON.stringify(withoutNew) !== JSON.stringify(before.lines)
          || !savedSearchLineContains(inserted, fieldValue)) return savedSearchApplyResult(operation, 'unknown', 0);
        affected = 1;
        assertStillBound();
        machine.clearline();
        assertStillBound();
        machine.buildtable();
        assertStillBound();
        var finalAdded = savedSearchMachineState(machine, { remaining: 1000000 }, true);
        assertStillBound();
        if (JSON.stringify(finalAdded.lines) !== JSON.stringify(added.lines)) return savedSearchApplyResult(operation, 'partial', affected);
        // The public occurrence index is zero-based (like remove.line); only
        // NetSuite's machine API uses one-based row numbers.
        var result = savedSearchApplyResult(operation, 'applied', affected, insertLine - 1);
        result.receipt = { fieldId: fieldValue, dropdownName: operation.dropdownName, line: insertLine - 1,
          revision: savedSearchMachineRevision(finalAdded) };
        var nativeOccurrence = savedSearchNativeOccurrence(operation, insertLine - 1);
        if (nativeOccurrence) result.receipt.nativeRow = nativeOccurrence;
        if (nativeOccurrence) {
          // One-shot correlation of the final redraw incarnation. The content
          // service never authorizes removal from this page-visible event alone.
          var finalNativeRow = document.getElementById(nativeOccurrence.id);
          var beforeNotice = savedSearchNativeOccurrence(operation, insertLine - 1);
          if (!finalNativeRow || !beforeNotice || JSON.stringify(beforeNotice) !== JSON.stringify(nativeOccurrence)
            || finalNativeRow.closest('table').closest('form') !== target.form) return savedSearchApplyResult(operation, 'partial', affected);
          var finalNativeCell = finalNativeRow.cells[1];
          var finalNativeTable = finalNativeRow.closest('table');
          finalNativeRow.dispatchEvent(new CustomEvent('nsp-saved-search-draft-inserted', { bubbles: false,
            detail: JSON.stringify({ phase: 'inserted', markerId: operation.cancelMarkerId, receipt: result.receipt }) }));
          // Notifications can invoke page listeners. Recheck native data before
          // the terminal passive binding proof; a changed result grants nothing.
          var afterNotice = savedSearchMachineState(machine, { remaining: 1000000 }, true);
          assertStillBound();
          if (JSON.stringify(afterNotice.lines) !== JSON.stringify(finalAdded.lines)
            || !finalNativeRow.isConnected || document.getElementById(nativeOccurrence.id) !== finalNativeRow
            || finalNativeRow.cells[1] !== finalNativeCell || finalNativeRow.closest('table') !== finalNativeTable
            || finalNativeTable.closest('form') !== target.form
            || JSON.stringify(savedSearchNativeOccurrence(operation, insertLine - 1)) !== JSON.stringify(nativeOccurrence)) {
            return savedSearchApplyResult(operation, 'partial', affected);
          }
        }
        certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false);
        return result;
      }
      var expected = before.lines.slice();
      if (operation.expectedOccurrence && operation.expectedOccurrence.nativeRow) {
        var expectedReceipt = operation.expectedOccurrence;
        var nativeReceipt = savedSearchNativeOccurrence(operation, operation.line);
        if (!nativeReceipt || JSON.stringify(nativeReceipt) !== JSON.stringify(expectedReceipt.nativeRow)) throw new Error('Saved Search original native occurrence changed.');
        var originalRow = document.getElementById(nativeReceipt.id);
        var originalCell = originalRow.cells[1];
        var originalTable = originalRow.closest('table');
        var originalTableForm = originalTable.closest('form');
        if (originalTableForm !== target.form) throw new Error('Saved Search native table owner changed.');
        var capturedRemovalMethods;
        if (operation.transitionPlan) {
          removalTransition = createSavedSearchRemovalTransition(originalTable, originalRow, sha256Hex, operation.transitionPlan.attempt);
          if (JSON.stringify(removalTransition.plan) !== JSON.stringify(operation.transitionPlan)) throw new Error('Saved Search removal plan changed.');
          capturedRemovalMethods = ['deleteline', 'clearline', 'buildtable'].map(function (name) {
            return savedSearchDraftMethod(machine, name, true);
          });
        }
        // Bound the exact ancestor chain as well as native table contents. SDK
        // callbacks can detach/reinsert the same table or form outside the
        // table subtree while preserving every row/cell/value reference.
        var prewriteAncestors = [];
        for (var ancestor = originalTable; ancestor; ancestor = ancestor.parentNode) {
          if (prewriteAncestors.length >= 64) throw new Error('Saved Search native table ancestry exceeds limits.');
          prewriteAncestors.push({ node: ancestor, parent: ancestor.parentNode });
        }
        var prewriteRows = Array.from(originalTable.rows).map(function (row) {
          return { row: row, cells: Array.from(row.cells), value: savedSearchNativeOccurrenceMarkup(row) };
        });
        var occurrenceProbe = function (phase) {
          var event = new CustomEvent('nsp-saved-search-draft-current', { cancelable: true, bubbles: false,
            // Primitive string detail is safe across Firefox page/content realms.
            detail: JSON.stringify({ phase: phase, revision: expectedReceipt.revision, line: expectedReceipt.line, fieldId: expectedReceipt.fieldId }) });
          if (lifetimeMarker.dispatchEvent(event) !== false || !event.defaultPrevented) throw new Error('Saved Search occurrence lifetime changed.');
        };
        // One-action history proof catches observable text/value ABA and clones
        // inside callback/SDK reads. It is drained/disconnected before the final
        // passive certificate and never persists beyond this receiver action.
        var prewriteChanged = false;
        var inspectPrewrite = function (records) {
          if (records.length > 2000) { prewriteChanged = true; return; }
          records.forEach(function (record) {
            var changes = Array.from(record.addedNodes || []).concat(Array.from(record.removedNodes || []));
            if (record.type === 'childList' && changes.some(function (node) {
              return prewriteAncestors.some(function (entry) { return node === entry.node || (node.nodeType === 1 && node.contains(entry.node)); });
            })) { prewriteChanged = true; return; }
            // Parent-chain observers are intentionally shallow: unrelated
            // sibling UI does not invalidate the native table certificate.
            if (record.target !== originalTable && !originalTable.contains(record.target)) return;
            var element = record.target.nodeType === 1 ? record.target : record.target.parentElement;
            var ownedRoot = element && element.closest('[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot], [data-nsp-field-id-badge="1"]');
            if (ownedRoot && !ownedRoot.matches('td,th,tr,table')) return;
            if (record.type === 'attributes' && ['class', 'style', 'data-nsp-field-highlight'].indexOf(record.attributeName) >= 0) return;
            if (record.type === 'childList' && changes.length && changes.every(function (node) {
              return node.nodeType === 1 && !node.matches('td,th,tr,table')
                && node.matches('[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot], [data-nsp-field-id-badge="1"]');
            })) return;
            prewriteChanged = true;
          });
        };
        var prewriteObserver = new MutationObserver(inspectPrewrite);
        prewriteObserver.observe(originalTable, { childList: true, subtree: true, attributes: true, characterData: true });
        prewriteAncestors.forEach(function (entry) {
          if (entry.parent) prewriteObserver.observe(entry.parent, { childList: true });
        });
        var deleteMetadata;
        try {
          assertStillBound();
          occurrenceProbe('before-remove');
          // Re-read AFTER callbacks, then compare every sealed native row/cell.
          deleteMetadata = readSavedSearchDraftMetadata(operation, target);
          var deleteState = savedSearchMachineState(machine, { remaining: 1000000 }, false, deleteMetadata.manager);
          certifySavedSearchOccurrence(operation, deleteState);
          if (!originalRow.isConnected || !originalTable.isConnected || document.getElementById(originalTable.id) !== originalTable
            || originalTable.closest('form') !== originalTableForm || originalTableForm !== target.form
            || prewriteAncestors.some(function (entry) { return entry.node.parentNode !== entry.parent; })
            || originalRow.closest('table') !== originalTable || document.getElementById(nativeReceipt.id) !== originalRow || originalRow.cells[1] !== originalCell
            || JSON.stringify(savedSearchNativeOccurrence(operation, operation.line)) !== JSON.stringify(nativeReceipt)
            || originalTable.rows.length !== prewriteRows.length || prewriteRows.some(function (entry, index) {
              return originalTable.rows[index] !== entry.row || entry.row.cells.length !== entry.cells.length
                || savedSearchNativeOccurrenceMarkup(entry.row) !== entry.value
                || entry.cells.some(function (cell, slot) { return entry.row.cells[slot] !== cell; });
            })) throw new Error('Saved Search original native occurrence changed.');
          inspectPrewrite(prewriteObserver.takeRecords());
          if (prewriteChanged) throw new Error('Saved Search prewrite history changed.');
        } finally { prewriteObserver.disconnect(); }
        // No callback, observer or await occurs after this passive certificate.
        certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false, deleteMetadata);
        if (removalTransition) {
          // Descriptor checks occur outside the permissive native-call interval.
          var verifyMethods = function () {
            ['deleteline', 'clearline', 'buildtable'].forEach(function (name, index) {
              if (savedSearchDraftMethod(machine, name, true) !== capturedRemovalMethods[index]) throw new Error('Saved Search removal methods changed.');
            });
          };
          removalTransition.strict(); verifyMethods(); removalTransition.strict();
          certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false, deleteMetadata);
          started = true;
          removalTransition.invoke('delete', capturedRemovalMethods[0], machine, [operation.line + 1, true], function () {
            certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false, deleteMetadata);
          });
          expected.splice(operation.line, 1);
          removalTransition.strict();
          var transitionRemoved = savedSearchMachineState(machine, { remaining: 1000000 }, true);
          certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false);
          removalTransition.strict();
          if (JSON.stringify(transitionRemoved.lines) !== JSON.stringify(expected)) return savedSearchApplyResult(operation, 'unknown', 0);
          affected = 1;
          verifyMethods(); removalTransition.strict();
          Reflect.apply(capturedRemovalMethods[1], machine, []);
          removalTransition.strict();
          certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false);
          verifyMethods(); removalTransition.strict();
          var buildMetadata = readSavedSearchDraftMetadata(operation, target);
          removalTransition.strict();
          removalTransition.invoke('build', capturedRemovalMethods[2], machine, [], function () {
            certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false, buildMetadata);
          });
          removalTransition.strict();
          var transitionFinal = savedSearchMachineState(machine, { remaining: 1000000 }, true);
          certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false);
          removalTransition.strict();
          if (JSON.stringify(transitionFinal.lines) !== JSON.stringify(expected) || originalRow.isConnected) return savedSearchApplyResult(operation, 'partial', affected);
          var transitionSegments = removalTransition.transcript();
          var transitionResult = savedSearchApplyResult(operation, 'applied', 1);
          transitionResult.removalReceipt = { v: 1, profile: 'related-append-last', attempt: operation.transitionPlan.attempt,
            auditId: operation.auditId, markerId: operation.cancelMarkerId, snapshotHash: operation.expectedHash,
            planHash: sha256Hex(JSON.stringify(operation.transitionPlan)), candidateHash: sha256Hex(JSON.stringify(expectedReceipt)),
            initialSdkHash: sha256Hex(JSON.stringify(before.lines)), expectedSdkHash: sha256Hex(JSON.stringify(expected)), terminalSdkHash: sha256Hex(JSON.stringify(transitionFinal.lines)),
            coverageHash: operation.transitionPlan.domHash, segments: transitionSegments, transcriptHash: sha256Hex(JSON.stringify(transitionSegments)), outcome: 'applied', count: 1 };
          removalTransition.strict();
          return transitionResult;
        }
        started = true;
        machine.deleteline(operation.line + 1, true);
        expected.splice(operation.line, 1);
        // The occurrence is being consumed. Its old row cannot validate normal
        // post-delete probes; retain passive document/form/SDK binding instead.
        certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false);
        var receiptRemoved = savedSearchMachineState(machine, { remaining: 1000000 }, true);
        if (JSON.stringify(receiptRemoved.lines) !== JSON.stringify(expected)) return savedSearchApplyResult(operation, 'unknown', 0);
        affected = 1;
        machine.clearline();
        certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false);
        machine.buildtable();
        certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false);
        var receiptFinal = savedSearchMachineState(machine, { remaining: 1000000 }, true);
        if (JSON.stringify(receiptFinal.lines) !== JSON.stringify(expected) || originalRow.isConnected) return savedSearchApplyResult(operation, 'partial', affected);
        var survivorRows = Array.from(originalTable.rows).map(function (row) { return { row: row, cells: Array.from(row.cells), value: savedSearchNativeOccurrenceMarkup(row) }; });
        occurrenceProbe('after-remove');
        // Re-certify after the callback as well. No spent receipt is reusable.
        var finalMetadata = readSavedSearchDraftMetadata(operation, target);
        var terminalRemoved = savedSearchMachineState(machine, { remaining: 1000000 }, true, finalMetadata.manager);
        if (JSON.stringify(terminalRemoved.lines) !== JSON.stringify(expected) || originalRow.isConnected
          || !originalTable.isConnected || document.getElementById(originalTable.id) !== originalTable
          || originalTable.rows.length !== survivorRows.length || survivorRows.some(function (entry, index) {
            return originalTable.rows[index] !== entry.row || savedSearchNativeOccurrenceMarkup(entry.row) !== entry.value
              || entry.row.cells.length !== entry.cells.length || entry.cells.some(function (cell, slot) { return entry.row.cells[slot] !== cell; });
          })) return savedSearchApplyResult(operation, 'partial', affected);
        certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false, finalMetadata);
        return savedSearchApplyResult(operation, 'applied', affected);
      }
      var rows = operation.action === 'remove' ? [operation.line + 1] : [];
      if (operation.action === 'removeBelow') {
        for (var row = before.count; row > before.active; row -= 1) rows.push(row);
      }
      if (!rows.length) return savedSearchApplyResult(operation, 'applied', 0);
      for (var deletion = 0; deletion < rows.length; deletion += 1) {
        assertStillBound();
        if (operation.expectedOccurrence) {
          var removalMetadata = readSavedSearchDraftMetadata(operation, target);
          var removalState = savedSearchMachineState(machine, { remaining: 1000000 }, false, removalMetadata.manager);
          certifySavedSearchOccurrence(operation, removalState);
          certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false, removalMetadata);
        }
        started = true;
        machine.deleteline(rows[deletion], true);
        assertStillBound();
        expected.splice(rows[deletion] - 1, 1);
        var removed = savedSearchMachineState(machine, { remaining: 1000000 }, true);
        assertStillBound();
        if (JSON.stringify(removed.lines) !== JSON.stringify(expected)) return savedSearchApplyResult(operation, affected ? 'partial' : 'unknown', affected);
        affected += 1;
      }
      assertStillBound();
      machine.clearline();
      assertStillBound();
      machine.buildtable();
      assertStillBound();
      var finalRemoved = savedSearchMachineState(machine, { remaining: 1000000 }, true);
      assertStillBound();
      if (JSON.stringify(finalRemoved.lines) !== JSON.stringify(expected)) return savedSearchApplyResult(operation, 'partial', affected);
      return savedSearchApplyResult(operation, 'applied', affected);
    } catch (_error) {
      if (apply) {
        if (!started) return savedSearchApplyResult(operation, 'blocked', 0, undefined, diagnostic.code);
        if (!affected || !target) return savedSearchApplyResult(operation, 'unknown', 0, undefined, diagnostic.code);
        // Retain proved rows only after one bounded metadata phase followed
        // by the same passive terminal certificate used by normal guards.
        // No line reader, ownership probe, native mutation or retry in recovery.
        try {
          if (continuityLost) throw new Error('Saved Search continuity was lost.');
          certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false);
          var recoveryMetadata = readSavedSearchDraftMetadata(operation, target);
          certifySavedSearchDraftBinding(operation, target, lifetimeMarker, false, recoveryMetadata);
        } catch (_recoveryError) {
          return savedSearchApplyResult(operation, 'unknown', 0, undefined, diagnostic.code);
        }
        return savedSearchApplyResult(operation, 'partial', affected, undefined, diagnostic.code);
      }
      if (diagnostic.contractValid) return { kind: 'savedSearchDraftSnapshot', action: operation.action, rejected: true, diagnostic: diagnostic.code };
      // Only stable technical text crosses the boundary; no draft/error payloads.
      throw new Error('Saved Search draft cannot be verified on this page.');
    } finally { if (removalTransition) removalTransition.dispose(); }
  }


  // Fixed FSM commands. Imported configuration is data and is never evaluated.
  function fsmCanonical(value) {
    if (Array.isArray(value)) return value.map(fsmCanonical);
    if (!value || typeof value !== 'object') return value;
    var result = Object.create(null);
    Object.keys(value).sort().forEach(function (key) { result[key] = fsmCanonical(value[key]); });
    return result;
  }
  function fsmHash(value) { return 'sha256:' + sha256Hex(value); }
  function fsmEqual(left, right) {
    return !!left && !!right && ['id', 'name', 'externalId', 'isInactive', 'sourceHash'].every(function (key) { return left[key] === right[key]; });
  }
  function fsmExpected(value) {
    return value && /^[1-9]\d{0,14}$/.test(value.id) && typeof value.name === 'string' && value.name.length <= 300
      && typeof value.externalId === 'string' && value.externalId.length <= 255 && typeof value.isInactive === 'boolean'
      && /^sha256:[a-f0-9]{64}$/.test(value.sourceHash);
  }
  function fsmMetadata(value) {
    var match = typeof value === 'string' && /^raccodeck:fsm:v1:([1-9]\d{0,19}):(version|backup):([^:]+):source:([1-9]\d{0,19})$/i.exec(value);
    if (!match) return null;
    var backup = match[2].toLowerCase() === 'backup';
    if (backup ? !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(match[3]) : !/^[1-9]\d*$/.test(match[3]) || !Number.isSafeInteger(Number(match[3]))) return null;
    return { familyId: match[1], sourceId: match[4], kind: backup ? 'backup' : 'version', version: backup ? null : Number(match[3]) };
  }
  function fsmValidate(operation) {
    var proposal = Object.create(null);
    Object.keys(operation).forEach(function (key) { if (key !== 'audit' && key !== 'recoverOnly' && key !== 'native') proposal[key] = operation[key]; });
    if (!operation.audit || typeof operation.audit.intentId !== 'string' || !operation.audit.intentId
      || operation.audit.payloadHash !== fsmHash(JSON.stringify(fsmCanonical(proposal)))
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operation.operationId)
      || !operation.context || !/^[A-Za-z0-9_-]{1,80}$/.test(operation.context.accountId) || !/^[1-9]\d{0,14}$/.test(operation.context.roleId)
      || !fsmExpected(operation.expected) || (operation.recoverOnly !== undefined && typeof operation.recoverOnly !== 'boolean')) throw new Error('Invalid FSM mutation contract.');
    function validSource(value) {
      if (typeof value !== 'string' || value.length > 1000000) return false;
      try {
        var parsed = JSON.parse(value); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
        var tokens = /"(?:\\.|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,]+/g, stack = [], tokenMatch;
        while ((tokenMatch = tokens.exec(value))) {
          var token = tokenMatch[0], frame = stack[stack.length - 1];
          if (token === '{' || token === '[') { stack.push({ keys: token === '{' ? new Set() : null, key: true }); if (stack.length > 200) return false; }
          else if (token === '}' || token === ']') stack.pop();
          else if (token === ',') { if (frame) frame.key = true; }
          else if (token[0] === '"' && frame && frame.keys && frame.key) { var key = JSON.parse(token); if (frame.keys.has(key)) return false; frame.keys.add(key); frame.key = false; }
        }
        return true;
      } catch (_) { return false; }
    }
    if (operation.kind === 'fsmConfigurationActivate') {
      if (!operation.expected.isInactive || !Array.isArray(operation.expectedActive) || operation.expectedActive.length > 100
        || operation.expectedActive.some(function (item) { return !fsmExpected(item) || item.isInactive || item.id === operation.expected.id; })
        || new Set(operation.expectedActive.map(function (item) { return item.id; })).size !== operation.expectedActive.length) throw new Error('Invalid FSM activation contract.');
      return;
    }
    var backup = operation.kind === 'fsmConfigurationUpdateWithBackup';
    var identity = backup ? operation.backup : operation.version;
    var family = fsmMetadata(operation.expected.externalId);
    var match = identity && fsmMetadata(identity.externalId);
    if (!validSource(operation.source) || !identity || typeof identity.name !== 'string' || !identity.name.trim() || identity.name.length > 300
      || !match || match.familyId !== (family ? family.familyId : operation.expected.id) || match.sourceId !== operation.expected.id
      || match.kind !== (backup ? 'backup' : 'version') || (!backup && match.version < 2)
      || (backup && (typeof operation.beforeSource !== 'string' || operation.beforeSource.length > 1000000 || fsmHash(operation.beforeSource) !== operation.expected.sourceHash || operation.beforeSource === operation.source))) throw new Error('Invalid FSM copy contract.');
  }
  function fsmLoadMutationModules() {
    // A fixed FSM action may never reopen the current URL or a fallback record
    // page just to obtain SuiteScript modules. Only this page's AMD is allowed.
    return new Promise(function (resolve, reject) {
      var req = typeof window.require === 'function' ? window.require : (typeof window.__nspRequire === 'function' ? window.__nspRequire : null);
      if (!req) { reject(new Error('FSM SuiteScript modules are unavailable on this page.')); return; }
      var settled = false;
      var timer = setTimeout(function () { finish(new Error('FSM module load timed out.')); }, Math.max(0, Math.min(3000, directEnvelope.expiresAt - Date.now())));
      function finish(error, modules) { if (settled) return; settled = true; clearTimeout(timer); if (error) reject(error); else resolve(modules); }
      try { req(['N/record', 'N/search', 'N/runtime', 'N/url'], function () { finish(null, Array.prototype.slice.call(arguments)); }, function (error) { finish(error); }); }
      catch (error) { finish(error); }
    });
  }
  async function runFsmMutation(operation) {
    fsmValidate(operation);
    var native = operation.native, nativeRoot = document.documentElement, nativeFrame = window.frameElement;
    if (!native || Object.keys(native).length !== (Object.hasOwn(native, 'ownerHostId') ? 5 : 4)
      || Object.hasOwn(native, 'ownerHostId') && native.ownerHostId !== 'nsp-command-center' || !['capture', 'execute', 'release'].includes(native.phase)
      || !/^nsp_fsm_[a-f0-9]{32}$/.test(native.leaseId) || !Number.isSafeInteger(native.issuedAt) || !Number.isSafeInteger(native.expiresAt)
      || native.expiresAt <= native.issuedAt || native.expiresAt - native.issuedAt > 30000 || directEnvelope.expiresAt !== native.expiresAt) throw new Error('FSM native lifetime is required.');
    var ownerAttribute = 'data-nsp-fsm-owner-' + native.leaseId, provenanceKey = '__nsp_fsm_' + native.leaseId;
    var nativeHost = native.ownerHostId ? document.getElementById('nsp-command-center') : null;
    var nativeShadow = nativeHost && nativeHost.shadowRoot, nativeHostParent = nativeHost && nativeHost.parentNode;
    var nativeTree = native.ownerHostId ? nativeShadow : document;
    var nativeMarker = nativeTree && nativeTree.getElementById(native.leaseId), nativeOwner = nativeMarker && nativeMarker.parentNode;
    var nativeContainer = nativeOwner && nativeOwner.parentNode;
    // Bounded identities; role-tagged primitives bind their original edges
    // even when two roles share a node. No references survive this invocation.
    var nativeNodes = [nativeRoot, nativeMarker, nativeOwner, nativeContainer];
    if (native.ownerHostId) nativeNodes.push(nativeHost, nativeShadow, nativeHostParent);
    var uniqueNativeNodes = nativeNodes.filter(function (node, index) { return node && nativeNodes.indexOf(node) === index; });
    var provenance = JSON.stringify([native.leaseId, native.issuedAt, native.expiresAt, operation.operationId, operation.audit.intentId, operation.audit.payloadHash, operation.recoverOnly === true]);
    function nodeProvenance(node) {
      var roles = []; nativeNodes.forEach(function (candidate, index) { if (candidate === node) roles.push(index); });
      return provenance + '|' + roles.join(',');
    }
    function restoreNativeRoot() {
      uniqueNativeNodes.forEach(function (node) {
        var descriptor = Object.getOwnPropertyDescriptor(node, provenanceKey);
        if (descriptor && descriptor.value === nodeProvenance(node) && descriptor.configurable === true && descriptor.enumerable === false) {
          delete node[provenanceKey];
          if (node === nativeRoot && node.getAttribute(ownerAttribute) === native.leaseId) node.removeAttribute(ownerAttribute);
        }
      });
    }
    if (native.phase === 'release') {
      restoreNativeRoot();
      return { kind: 'fsmNativeLifetime', phase: 'release', operationId: operation.operationId, leaseId: native.leaseId };
    }
    function assertNativeOwner(captured) {
      assertDirectEnvelope(directEnvelope);
      if (Date.now() < native.issuedAt || Date.now() >= native.expiresAt || document.documentElement !== nativeRoot || !nativeRoot.isConnected
        || nativeRoot.getAttribute(ownerAttribute) !== native.leaseId || window.frameElement !== nativeFrame
        || !nativeMarker || !nativeMarker.isConnected || !nativeTree || nativeTree.getElementById(native.leaseId) !== nativeMarker
        || nativeMarker.getRootNode() !== nativeTree || nativeMarker.ownerDocument !== document
        || nativeMarker.getAttribute('data-nsp-fsm-owner') !== native.leaseId || nativeMarker.parentNode !== nativeOwner || !nativeOwner || !nativeOwner.isConnected
        || !nativeContainer || !nativeContainer.isConnected || nativeOwner.parentNode !== nativeContainer
        || native.ownerHostId && (!nativeHost || !nativeHost.isConnected || document.getElementById('nsp-command-center') !== nativeHost
          || document.querySelectorAll('#nsp-command-center').length !== 1 || !nativeShadow || nativeShadow.mode !== 'open'
          || nativeHost.shadowRoot !== nativeShadow || nativeHost.parentNode !== nativeHostParent || !nativeHostParent || !nativeHostParent.isConnected)
        || nativeFrame && (!nativeFrame.isConnected || nativeFrame.contentDocument !== document)) throw new Error('FSM native owning lifetime was revoked.');
      if (captured) {
        uniqueNativeNodes.forEach(function (node) {
          var descriptor = Object.getOwnPropertyDescriptor(node, provenanceKey);
          if (!descriptor || descriptor.value !== nodeProvenance(node) || descriptor.configurable !== true || descriptor.enumerable !== false) throw new Error('FSM original MAIN owner provenance is unavailable.');
        });
      }
    }
    assertNativeOwner(false);
    if (native.phase === 'capture') {
      uniqueNativeNodes.forEach(function (node) { if (provenanceKey in node || !Object.isExtensible(node)) throw new Error('FSM native owner cannot be captured.'); });
      try {
        uniqueNativeNodes.forEach(function (node) { Object.defineProperty(node, provenanceKey, { value: nodeProvenance(node), configurable: true, enumerable: false }); });
        assertNativeOwner(true);
      } catch (error) { restoreNativeRoot(); throw error; }
      return { kind: 'fsmNativeLifetime', phase: 'capture', operationId: operation.operationId, leaseId: native.leaseId };
    }
    assertNativeOwner(true);
    var observed = Object.create(null), copiedId, started = false, completed = false;
    var stage = 'prepare', readingId;
    function fail(reason) { var error = new Error('FSM verification stopped.'); error.fsmReason = reason; throw error; }
    async function callRecord(owner, method, args) {
      guard();
      // Promise APIs keep the browser responsive. A rejection is never retried.
      if (typeof owner[method].promise === 'function') return await owner[method].promise(args);
      return owner[method](args);
    }
    var record, search, runtime, urlModule, changed = [];
    var type = 'customrecord_nx_configuration', jsonField = 'custrecord_nx_json';
    function result(status, outcome, message) {
      var value = { kind: operation.kind, operationId: operation.operationId, recordId: operation.expected.id, status: status, outcome: outcome,
        observed: Object.keys(observed).map(function (id) { return observed[id]; }), message: message };
      if (copiedId) value[operation.kind === 'fsmConfigurationUpdateWithBackup' ? 'backupId' : 'versionId'] = copiedId;
      return value;
    }
    function guard() {
      if (Date.now() >= directEnvelope.expiresAt) fail('timeout');
      try { assertNativeOwner(true); } catch (_) { fail('context-changed'); }
      assertDirectEnvelope(directEnvelope);
      if (String(runtime.accountId).toLowerCase() !== operation.context.accountId.toLowerCase()
        || String(runtime.getCurrentUser().role) !== operation.context.roleId) fail('context-changed');
    }
    async function read(id) {
      readingId = String(id); guard(); var loaded = await callRecord(record, 'load', { type: type, id: id, isDynamic: false });
      guard();
      if (!loaded || String(loaded.id) !== String(id) || typeof loaded.type !== 'string' || loaded.type.toLowerCase() !== type) throw new Error('FSM loaded record identity changed.');
      if (typeof __NSP_FSM_EXACT_SOURCE__ !== 'function') throw new Error('FSM exact source reader is unavailable.');
      // Client getValue can replace literal <br> inside JSON strings with LF.
      // Every reviewed hash and reread therefore uses the same saved XML source.
      var exact = await __NSP_FSM_EXACT_SOURCE__(String(id), urlModule, guard, directEnvelope.expiresAt);
      guard();
      if (!exact || exact.id !== String(id) || typeof exact.source !== 'string' || exact.source.length > 5000000) throw new Error('FSM snapshot unavailable.');
      var source = exact.source;
      var snapshot = { id: exact.id, name: exact.name, externalId: exact.externalId, isInactive: exact.isInactive, sourceHash: fsmHash(source) };
      if (!fsmExpected(snapshot)) throw new Error('FSM snapshot invalid.');
      observed[snapshot.id] = snapshot; return { snapshot: snapshot, source: source };
    }
    async function expect(expected, exactSource) {
      var current = await read(expected.id);
      if (['id', 'name', 'externalId', 'isInactive'].some(function (key) { return current.snapshot[key] !== expected[key]; })) fail('metadata-mismatch');
      if (current.snapshot.sourceHash !== expected.sourceHash || (exactSource !== undefined && current.source !== exactSource)) fail('source-mismatch');
      return current;
    }
    function find(filters, limit) {
      guard(); var rows = search.create({ type: type, filters: filters, columns: ['internalid'] }).run().getRange({ start: 0, end: limit + 1 });
      if (!Array.isArray(rows) || rows.length > limit) throw new Error('FSM search incomplete.');
      var ids = rows.map(function (row) { return String(row.id || row.getValue({ name: 'internalid' })); });
      if (ids.some(function (id) { return !/^[1-9]\d{0,14}$/.test(id); }) || new Set(ids).size !== ids.length) throw new Error('FSM search invalid.');
      return ids;
    }
    function activeIds() { return find([['isinactive', 'is', 'F']], 100).sort(); }
    function expectActive(ids) { if (JSON.stringify(activeIds()) !== JSON.stringify(ids.slice().sort())) fail('active-set-changed'); }
    async function submit(id, values) {
      guard(); if (operation.recoverOnly) throw new Error('FSM recovery is read only.'); started = true;
      await callRecord(record, 'submitFields', { type: type, id: id, values: values, options: { enableSourcing: false, ignoreMandatoryFields: false } });
      guard();
    }
    function copyExpected(identity, id, sourceHash) { return { id: id, name: identity.name, externalId: identity.externalId, isInactive: true, sourceHash: sourceHash }; }
    async function familyVersionIds() {
      var metadata = fsmMetadata(operation.version.externalId);
      var prefix = 'raccodeck:fsm:v1:' + metadata.familyId + ':version:' + metadata.version + ':source:';
      var matches = [];
      for (var id of find([['externalidstring', 'startswith', prefix]], 100)) {
        var existingMetadata = fsmMetadata((await read(id)).snapshot.externalId);
        if (existingMetadata && existingMetadata.kind === 'version' && existingMetadata.familyId === metadata.familyId && existingMetadata.version === metadata.version) matches.push(id);
      }
      return matches;
    }
    async function versionCollisionAfterCopy() {
      var ids = await familyVersionIds();
      if (ids.indexOf(copiedId) < 0) fail('version-not-indexed');
      return ids.some(function (id) { return id !== copiedId; });
    }
    async function activationState(inactiveIds) {
      await expect(operation.expected);
      for (var item of operation.expectedActive) await expect(Object.assign({}, item, { isInactive: inactiveIds.indexOf(item.id) >= 0 }));
      expectActive(operation.expectedActive.filter(function (item) { return inactiveIds.indexOf(item.id) < 0; }).map(function (item) { return item.id; }));
    }
    try {
      var modules = await fsmLoadMutationModules(); record = modules[0]; search = modules[1]; runtime = modules[2]; urlModule = modules[3]; guard();
      if (operation.kind === 'fsmConfigurationActivate') {
        stage = operation.recoverOnly ? 'recovery' : 'activation';
        if (operation.recoverOnly) {
          try {
            await expect(Object.assign({}, operation.expected, { isInactive: false }));
            for (var item of operation.expectedActive) await expect(Object.assign({}, item, { isInactive: true })); expectActive([operation.expected.id]);
            return result('recovered', 'activated', 'Activation was verified by fresh reads.');
          } catch (_) {
            await activationState([]); return result('recovered', 'unchanged', 'Fresh reads show the original reviewed activation state.');
          }
        }
        await activationState([]);
        for (var index = 0; index < operation.expectedActive.length; index++) {
          await activationState(changed); var old = operation.expectedActive[index]; await submit(old.id, { isinactive: true }); changed.push(old.id);
          await expect(Object.assign({}, old, { isInactive: true }));
        }
        await activationState(changed); await submit(operation.expected.id, { isinactive: false }); completed = true;
        await expect(Object.assign({}, operation.expected, { isInactive: false }));
        for (var item of operation.expectedActive) await expect(Object.assign({}, item, { isInactive: true })); expectActive([operation.expected.id]);
        return result('success', 'activated', 'The selected configuration is active and the reviewed previous configurations are inactive.');
      }
      var backup = operation.kind === 'fsmConfigurationUpdateWithBackup';
      var identity = backup ? operation.backup : operation.version;
      var copySource = backup ? operation.beforeSource : operation.source;
      stage = operation.recoverOnly ? 'recovery' : 'check-version';
      var existing = find([['externalidstring', 'is', identity.externalId]], 1);
      if (operation.recoverOnly) {
        if (!existing.length) { await expect(operation.expected, backup ? operation.beforeSource : undefined); return result('recovered', 'unchanged', 'No matching copy is visible and fresh reads show the original reviewed state. Recovery did not retry the operation.'); }
        copiedId = existing[0]; if (copiedId === operation.expected.id) throw new Error('FSM copy identity invalid.');
        await expect(copyExpected(identity, copiedId, fsmHash(copySource)), copySource);
        if (backup) {
          var currentOriginal = await read(operation.expected.id);
          if (fsmEqual(currentOriginal.snapshot, operation.expected) && currentOriginal.source === operation.beforeSource) return result('recovered', 'unchanged', 'The inactive backup exists and fresh reads show the original reviewed source unchanged.');
        }
        await expect(backup ? Object.assign({}, operation.expected, { sourceHash: fsmHash(operation.source) }) : operation.expected, backup ? operation.source : undefined);
        if (!backup && await versionCollisionAfterCopy()) return result('collision', 'version-created', 'The inactive copy exists, but another record now has the same family version number. Keep both copies and review a new version proposal.');
        return result('recovered', backup ? 'updated' : 'version-created', 'The existing operation outcome was verified by fresh reads.');
      }
      if (existing.length) return result('collision', 'unchanged', 'The proposed external ID already exists. Refresh the list and review a new proposal.');
      if (!backup && (await familyVersionIds()).length) return result('collision', 'unchanged', 'This family version number is already in use, including versions copied from another source. Refresh and review a new proposal.');
      stage = 'check-original';
      await expect(operation.expected, backup ? operation.beforeSource : undefined); guard();
      stage = 'copy';
      var copy = await callRecord(record, 'copy', { type: type, id: operation.expected.id, isDynamic: false });
      guard();
      guard(); copy.setValue({ fieldId: 'isinactive', value: true }); guard(); copy.setValue({ fieldId: 'name', value: identity.name });
      guard(); copy.setValue({ fieldId: 'externalid', value: identity.externalId }); guard(); copy.setValue({ fieldId: jsonField, value: copySource });
      await expect(operation.expected, backup ? operation.beforeSource : undefined); guard(); started = true;
      copiedId = String(await callRecord(copy, 'save', { enableSourcing: false, ignoreMandatoryFields: false }));
      if (!/^[1-9]\d{0,14}$/.test(copiedId) || copiedId === operation.expected.id) throw new Error('FSM copy identity invalid.');
      stage = 'verify-copy';
      await expect(copyExpected(identity, copiedId, fsmHash(copySource)), copySource);
      stage = 'verify-original';
      await expect(operation.expected, backup ? operation.beforeSource : undefined);
      stage = 'check-version';
      if (!backup && await versionCollisionAfterCopy()) return result('collision', 'version-created', 'The inactive copy was created, but a concurrent record has the same family version number. Keep both copies and review a new version proposal.');
      if (backup) {
        stage = 'update';
        var values = {}; values[jsonField] = operation.source; await submit(operation.expected.id, values); completed = true;
        stage = 'verify-update';
        await expect(Object.assign({}, operation.expected, { sourceHash: fsmHash(operation.source) }), operation.source);
        await expect(copyExpected(identity, copiedId, fsmHash(copySource)), copySource);
      }
      return result('success', backup ? 'updated' : 'version-created', backup ? 'The inactive backup and exact updated source were verified.' : 'The new inactive version and unchanged original were verified.');
    } catch (_error) {
      var diagnostic = { stage: stage, reason: _error && _error.fsmReason || (Date.now() >= directEnvelope.expiresAt || _error && _error.name === 'AbortError' ? 'timeout' : _error && _error.code === 'FSM_EXACT_INCOMPLETE' ? 'read-unavailable' : 'operation-failed') };
      if (/^[1-9]\d{0,14}$/.test(readingId || '')) diagnostic.recordId = readingId;
      // Compensation is permitted only while every observed state still matches
      // this command. Expiration, context changes and concurrent edits stop it.
      if (!operation.recoverOnly && operation.kind === 'fsmConfigurationActivate' && changed.length && !completed) {
        try {
          await activationState(changed);
          while (changed.length) { await activationState(changed); var restoreId = changed[changed.length - 1]; await submit(restoreId, { isinactive: false }); changed.pop(); }
          await activationState([]); return result('recovered', 'compensated', 'Activation failed; fresh checks verified restoration of the reviewed previous active configurations.');
        } catch (_compensationError) { /* Report observed state; never guess. */ }
      }
      // Return snapshots already observed during this command. Additional async
      // reads here could hang and hide the precise failure and returned copy ID.
      // The explicit read-only recovery action obtains fresh account evidence.
      var failed = result(operation.recoverOnly ? 'unknown' : started ? (copiedId || changed.length ? 'partial' : 'unknown') : 'blocked', !operation.recoverOnly && !started ? 'unchanged' : 'unknown',
        operation.recoverOnly ? 'Fresh reads could not establish the final outcome. No mutation was retried.' : started ? 'The operation did not complete verification. Preserve this proposal and use recovery to inspect the outcome.' : 'The reviewed context or record state could not be verified. Refresh and review again.');
      failed.diagnostic = diagnostic; return failed;
    } finally {
      // Exact closure-owned root, including a detached one; never a new root.
      restoreNativeRoot();
    }
  }

  function runBundleDropdown(operation) {
    var base = ['kind', 'featureId', 'dropdownName', 'phase', 'generation', 'cancelMarkerId', 'issuedAt', 'expiresAt', 'url'];
    var effects = operation.phase === 'select' ? ['catalogueHash', 'selectedValue', 'rowToken', 'index', 'value'] : operation.phase === 'view' ? ['catalogueHash', 'selectedValue', 'view'] : [];
    var token = function (value) { return typeof value === 'string' && /^nsp_bundle_[a-z0-9_]{1,96}$/i.test(value); };
    var validOptions = function (options) { return Array.isArray(options) && options.length <= 2048 && options.every(function (option) {
      return option && Object.keys(option).length === 2 && typeof option.value === 'string' && option.value.length <= 128 && !/[\u0000-\u001f\u007f]/.test(option.value)
        && typeof option.text === 'string' && option.text.length <= 512 && !/[\u0000-\u001f\u007f]/.test(option.text);
    }); };
    if (!base.every(function (key) { return Object.hasOwn(operation, key); }) || !effects.every(function(key) { return Object.hasOwn(operation,key); }) || Object.keys(operation).some(function (key) { return !base.includes(key) && key !== 'controllerId' && !effects.includes(key); })
      || operation.kind !== 'bundleDropdown' || operation.featureId !== 'bundle-dropdown-enhancer' || operation.dropdownName !== 'bundlefilter'
      || !['snapshot', 'probe', 'open', 'close', 'release', 'select', 'view'].includes(operation.phase) || !token(operation.generation) || !token(operation.cancelMarkerId)
      || (operation.phase !== 'snapshot' && !token(operation.controllerId)) || (operation.controllerId !== undefined && !token(operation.controllerId))
      || !Number.isSafeInteger(operation.issuedAt) || !Number.isSafeInteger(operation.expiresAt) || operation.expiresAt <= operation.issuedAt
      || operation.expiresAt - operation.issuedAt > 5000) throw new Error('Invalid bundle dropdown schema.');
    if (effects.length && (!/^[a-f0-9]{64}$/.test(operation.catalogueHash) || typeof operation.selectedValue !== 'string' || operation.selectedValue.length > 128 || /[\u0000-\u001f\u007f]/.test(operation.selectedValue))) throw new Error('Invalid bundle effect precondition.');
    if (operation.phase === 'select' && (!Number.isInteger(operation.index) || operation.index < 0 || operation.index >= 2048 || operation.rowToken !== operation.controllerId + '_' + operation.index || typeof operation.value !== 'string' || operation.value.length > 128 || /[\u0000-\u001f\u007f]/.test(operation.value))) throw new Error('Invalid bundle selected row.');
    var view = operation.view;
    if (operation.phase === 'view' && (!view || Object.keys(view).length !== 5 || !token(view.viewId) || !Array.isArray(view.labels) || view.labels.length > 2048
      || !view.labels.every(function(label) { return typeof label === 'string' && label.length <= 512 && !/[\u0000-\u001f\u007f]/.test(label); })
      || !Array.isArray(view.order) || view.order.length !== view.labels.length || new Set(view.order).size !== view.order.length
      || !view.order.every(function(index) { return Number.isInteger(index) && index >= 0 && index < view.labels.length; })
      || typeof view.query !== 'string' || view.query.length > 512 || /[\u0000-\u001f\u007f]/.test(view.query)
      || (view.activeIndex !== null && (!Number.isInteger(view.activeIndex) || view.activeIndex < 0 || view.activeIndex >= view.labels.length)))) throw new Error('Invalid bundle view.');
    var root = document.documentElement, marker = document.getElementById(operation.cancelMarkerId);
    var inputs = document.querySelectorAll('input[name="inpt_bundlefilter"]'), wrappers = document.querySelectorAll('.ns-dropdown[data-name="bundlefilter"]');
    var input = inputs.length === 1 ? inputs[0] : null, wrapper = wrappers.length === 1 ? wrappers[0] : null;
    if (!input || !wrapper || !input.form || wrapper.closest('form') !== input.form || typeof window.getDropdown !== 'function') throw new Error('Bundle native target is unavailable.');
    var dropdown = window.getDropdown(input), hidden = dropdown && dropdown.hddn;
    if (!dropdown || dropdown.inpt !== input || (dropdown.name !== undefined && dropdown.name !== 'bundlefilter') || !(hidden instanceof HTMLInputElement)
      || hidden.ownerDocument !== document || !hidden.isConnected || hidden.form !== input.form) throw new Error('Bundle native binding is unavailable.');
    var provenanceKey = '__raccodeckBundleDropdownInstance', controllerId = operation.controllerId, created = false;
    function assertBound(provenance) {
      assertDirectEnvelope(directEnvelope);
      if (operation.issuedAt > Date.now() || Date.now() >= operation.expiresAt || directEnvelope.expiresAt > operation.expiresAt || operation.url !== directEnvelope.pageUrl
        || document.documentElement !== root || !root.isConnected || !marker || !marker.isConnected || marker.ownerDocument !== document || !root.contains(marker)
        || marker.getAttribute('data-nsp-bundle-lifetime') !== operation.generation
        || (operation.phase === 'release' ? marker.getAttribute('data-nsp-bundle-revoked') !== '1' : marker.getAttribute('data-nsp-bundle-revoked') === '1')
        || document.querySelectorAll('[id="' + operation.cancelMarkerId + '"]').length !== 1
        || document.querySelectorAll('input[name="inpt_bundlefilter"]').length !== 1 || document.querySelector('input[name="inpt_bundlefilter"]') !== input
        || document.querySelectorAll('.ns-dropdown[data-name="bundlefilter"]').length !== 1 || document.querySelector('.ns-dropdown[data-name="bundlefilter"]') !== wrapper
        || !input.isConnected || !wrapper.isConnected || wrapper.closest('form') !== input.form || !hidden.isConnected || hidden.form !== input.form
        || window.getDropdown(input) !== dropdown || dropdown.inpt !== input || dropdown.hddn !== hidden) throw new Error('Bundle action was revoked or replaced.');
      if (provenance) { var owned = Object.getOwnPropertyDescriptor(dropdown, provenanceKey);
        if (!owned || owned.value !== controllerId || owned.enumerable || !owned.configurable || owned.writable) throw new Error('Bundle controller provenance changed.'); }
    }
    function readOptions() {
      if (!Array.isArray(dropdown.valueArray) || !Array.isArray(dropdown.textArray) || dropdown.valueArray.length !== dropdown.textArray.length) throw new Error('Complete bundle catalogue is unavailable.');
      var options = dropdown.valueArray.map(function (value, index) { return { text: dropdown.textArray[index], value: value }; });
      if (!validOptions(options)) throw new Error('Bundle catalogue exceeds supported bounds.'); return options;
    }
    function catalogueHash(options) { return fsmHash(JSON.stringify(options.map(function (option) { return [option.value, option.text]; }))).slice(7); }
    function nativeCall(method) {
      var nativeFlags = { own: Object.hasOwn(dropdown, 'noslaving'), value: dropdown.noslaving }, hiddenFlags = { own: Object.hasOwn(hidden, 'noslaving'), value: hidden.noslaving };
      var onchange = hidden.getAttribute('onchange'), selection = hidden.value;
      try { assertBound(method !== 'getValue'); return dropdown[method](); }
      finally {
        // Exact restoration is confined to the captured same native target.
        if (dropdown.inpt === input && dropdown.hddn === hidden && hidden.isConnected && window.getDropdown(input) === dropdown) {
          if (nativeFlags.own) dropdown.noslaving = nativeFlags.value; else delete dropdown.noslaving;
          if (hiddenFlags.own) hidden.noslaving = hiddenFlags.value; else delete hidden.noslaving;
          if (onchange === null) hidden.removeAttribute('onchange'); else hidden.setAttribute('onchange', onchange);
          hidden.value = selection;
        }
      }
    }
    assertBound(false);
    if (operation.phase === 'release') {
      // A revoked known controller releases owned metadata only. No catalogue,
      // selection, native interaction or business-state claim is needed here.
      assertBound(true);
      var releasedPopup = dropdown.div;
      if (releasedPopup instanceof HTMLElement && releasedPopup.ownerDocument === document
        && releasedPopup.getAttribute('data-nsp-bundle-controller') === controllerId) {
        assertBound(true); releasedPopup.removeAttribute('data-nsp-bundle-controller');
      }
      if (Array.isArray(dropdown.divArray)) dropdown.divArray.forEach(function (node, index) {
        if (node instanceof HTMLElement && node.ownerDocument === document && node.getAttribute('data-nsp-bundle-option') === controllerId + '_' + index) {
          assertBound(true); node.removeAttribute('data-nsp-bundle-option');
        }
      });
      assertBound(true); delete dropdown[provenanceKey];
      return { kind: 'bundleDropdown', phase: 'release', generation: operation.generation, controllerId: controllerId, outcome: 'released' };
    }
    var before = readOptions(), beforeHash = catalogueHash(before), selected = hidden.value;
    if (typeof dropdown.getValue !== 'function' || nativeCall('getValue') !== selected) throw new Error('Bundle selection is not verifiable.');
    assertBound(false);
    if (operation.phase === 'snapshot' && !Object.hasOwn(dropdown, provenanceKey)) {
      if (provenanceKey in dropdown || !Object.isExtensible(dropdown)) throw new Error('Bundle provenance is unavailable.');
      controllerId = controllerId || 'nsp_bundle_controller_' + Date.now() + '_' + Math.random().toString(36).slice(2);
      assertBound(false); Object.defineProperty(dropdown, provenanceKey, { value: controllerId, enumerable: false, writable: false, configurable: true }); created = true;
    }
    try {
      assertBound(true);
      var popup = dropdown.div, rows = [], popupToken = null;
      function popupOwned() {
        popup = dropdown.div;
        if (!popup || !popup.isConnected || popup.ownerDocument !== document) return false;
        var registry = window.dropdowns;
        if (registry && typeof registry === 'object') {
          var owners = Object.keys(registry).map(function (key) { return registry[key]; }).filter(function (candidate) { return candidate && candidate.div === popup && candidate.bOpen; });
          if (owners.some(function (owner) { return owner !== dropdown; })) return false;
          if (dropdown.bOpen && owners.length === 1 && owners[0] === dropdown) return true;
          if (!owners.length && Object.keys(registry).some(function (key) { return registry[key] === dropdown; }) && popup.getAttribute('data-nsp-bundle-controller') === controllerId) return true;
        }
        return wrapper.contains(popup) || (input.getAttribute('aria-controls') && document.getElementById(input.getAttribute('aria-controls')) === popup);
      }
      if (operation.phase !== 'release' && popup && popup.getAttribute('data-nsp-bundle-controller') === controllerId && !popupOwned()) throw new Error('Native bundle popup switched controller.');
      if (operation.phase === 'open' || operation.phase === 'close') {
        if (typeof dropdown[operation.phase] !== 'function') throw new Error('Fixed native bundle interaction is unavailable.');
        // Never open or close a portal currently owned by another controller.
        if (popup && !popupOwned()) throw new Error('Bundle popup owner is unavailable.');
        nativeCall(operation.phase); assertBound(true);
      }
      if (popupOwned() && dropdown.bOpen) {
        var previous = popup.getAttribute('data-nsp-bundle-controller');
        if (previous !== null && previous !== controllerId) throw new Error('Foreign bundle popup metadata.');
        var nativeRows = dropdown.divArray;
        if (!Array.isArray(nativeRows) || nativeRows.length !== before.length || new Set(nativeRows).size !== nativeRows.length
          || nativeRows.some(function (row) { return !(row instanceof HTMLElement) || !row.isConnected || row.ownerDocument !== document || !popup.contains(row); })) throw new Error('Native bundle rows are unavailable.');
        nativeRows.forEach(function (row, index) { var value = controllerId + '_' + index, old = row.getAttribute('data-nsp-bundle-option');
          if (old !== null && old !== value) throw new Error('Foreign bundle row metadata.'); });
        assertBound(true); popup.setAttribute('data-nsp-bundle-controller', controllerId); popupToken = controllerId;
        nativeRows.forEach(function (row, index) { assertBound(true); var value = controllerId + '_' + index; row.setAttribute('data-nsp-bundle-option', value); rows.push({ token: value, index: index }); });
      }
      if (effects.length) {
        function assertEffect() {
          assertBound(true);
          if (!dropdown.bOpen || !popupOwned() || popup.getAttribute('data-nsp-bundle-controller') !== controllerId
            || catalogueHash(readOptions()) !== operation.catalogueHash || hidden.value !== operation.selectedValue
            || !Array.isArray(dropdown.divArray) || dropdown.divArray.length !== before.length
            || dropdown.divArray.some(function(row,index) { return !(row instanceof HTMLElement) || !row.isConnected || row.ownerDocument !== document || !popup.contains(row) || row.getAttribute('data-nsp-bundle-option') !== controllerId + '_' + index; })) throw new Error('Bundle effect ownership changed.');
        }
        assertEffect();
        if (operation.phase === 'select') {
          var chosen = dropdown.divArray[operation.index];
          if (!chosen || before[operation.index].value !== operation.value || chosen.getAttribute('data-nsp-bundle-option') !== operation.rowToken || chosen.style.display === 'none') throw new Error('Bundle selected row is unavailable.');
          var choiceFlags = { own: Object.hasOwn(dropdown, 'noslaving'), value: dropdown.noslaving }, choiceHiddenFlags = { own: Object.hasOwn(hidden, 'noslaving'), value: hidden.noslaving }, choiceOnchange = hidden.getAttribute('onchange');
          try { assertEffect(); chosen.click(); }
          finally { if (dropdown.inpt === input && dropdown.hddn === hidden && hidden.isConnected && window.getDropdown(input) === dropdown) {
            if (choiceFlags.own) dropdown.noslaving = choiceFlags.value; else delete dropdown.noslaving;
            if (choiceHiddenFlags.own) hidden.noslaving = choiceHiddenFlags.value; else delete hidden.noslaving;
            if (choiceOnchange === null) hidden.removeAttribute('onchange'); else hidden.setAttribute('onchange', choiceOnchange);
          } }
          assertBound(true);
          if (nativeCall('getValue') !== operation.value || hidden.value !== operation.value) throw new Error('Native selection is unconfirmed.');
          selected = hidden.value; rows = []; popupToken = null;
        } else {
          var search = popup.querySelector('.nsp-dropdown-search-input'), holder = document.getElementById(view.viewId);
          if (view.labels.length !== before.length || marker.getAttribute('data-nsp-bundle-view') !== view.viewId || (search && search.value !== view.query)
            || !holder || holder.parentElement !== marker || holder.tagName !== 'SPAN' || holder.attributes.length !== 2
            || holder.getAttribute('data-nsp-bundle-view-controller') !== controllerId || document.querySelectorAll('[id="' + view.viewId + '"]').length !== 1
            || holder.childNodes.length !== before.length || !dropdown.divArray.every(function(row) { return row.parentElement === dropdown.divArray[0].parentElement; })) throw new Error('Bundle view was superseded.');
          var preparedRows = Array.from(holder.childNodes);
          preparedRows.forEach(function(prepared,index) {
            if (!(prepared instanceof HTMLElement) || prepared.tagName !== 'SPAN' || prepared.attributes.length !== 1
              || prepared.getAttribute('data-nsp-bundle-view-row') !== controllerId + '_' + index || prepared.textContent !== view.labels[index]
              || !Array.from(prepared.childNodes).every(function(node) { return node.nodeType === 3 || (node instanceof HTMLElement && node.tagName === 'MARK'
                && node.attributes.length === 1 && node.className === 'nsp-bundle-match' && Array.from(node.childNodes).every(function(child) { return child.nodeType === 3; })); })) throw new Error('Bundle prepared view contains foreign nodes.');
          });
          var normalize = function(text) { return text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim(); }, query = normalize(view.query);
          var active = view.activeIndex === null ? (query ? view.order.find(function(index) { return normalize(view.labels[index]).includes(query); }) : undefined) : view.activeIndex;
          view.order.forEach(function(index, at) {
            assertEffect(); if (marker.getAttribute('data-nsp-bundle-view') !== view.viewId || (search && search.value !== view.query)) throw new Error('Bundle view was superseded.');
            var row = dropdown.divArray[index], label = view.labels[index], start = query ? normalize(label).indexOf(query) : -1;
            var currentRows = Array.from(row.parentElement.children).filter(function(node) { return dropdown.divArray.includes(node); });
            if (currentRows[at] !== row) row.parentElement.insertBefore(row,currentRows[at] || null);
            row.replaceChildren.apply(row, Array.from(preparedRows[index].childNodes));
            row.setAttribute('data-nsp-orig-text',label); row.style.display = query && start < 0 ? 'none' : '';
            row.classList.toggle('nsp-active-option',index === active); row.style.backgroundColor = index === active ? '#dceaf7' : '';
          });
        }
      }
      var current = readOptions(), currentHash = catalogueHash(current);
      if (currentHash !== beforeHash || hidden.value !== selected) throw new Error('Bundle native state changed during observation.');
      if (operation.phase !== 'release') assertBound(true);
      var result = { kind: 'bundleDropdown', phase: operation.phase, generation: operation.generation, controllerId: controllerId,
        beforeHash: beforeHash, catalogueHash: currentHash, options: current, selection: hidden.value, count: current.length,
        popupToken: popupToken, rows: rows, isOpen: dropdown.bOpen === true,
        outcome: operation.phase === 'open' ? 'opened' : operation.phase === 'close' ? 'closed' : operation.phase === 'release' ? 'released' : operation.phase === 'select' ? 'selected' : operation.phase === 'view' ? 'viewed' : 'observed' };
      if (new TextEncoder().encode(JSON.stringify(result)).length > 524288) throw new Error('Bundle result exceeds supported bounds.'); return result;
    } catch (error) {
      if (created && Object.getOwnPropertyDescriptor(dropdown, provenanceKey)?.value === controllerId) delete dropdown[provenanceKey];
      throw error;
    }
  }

  async function runAdvancedPdfEditorReplace(operation) {
    var keys = ['kind','phase','leaseId','intentId','issuedAt','expiresAt','url','role','auditRole','templateId','editorKey','editorInstanceId','source','replacement','sourceHash','replacementHash','payloadHash'];
    if (!hasExactKeys(operation, keys) || !['capture','execute','release'].includes(operation.phase) || typeof operation.leaseId !== 'string' || !/^nsp_pdf_[a-f0-9]{32}$/.test(operation.leaseId)
      || typeof operation.intentId !== 'string' || !/^hra2:[a-zA-Z0-9_:-]{1,255}$/.test(operation.intentId) || typeof operation.source !== 'string' || typeof operation.replacement !== 'string'
      || operation.source.length > 1000000 || operation.replacement.length > 1000000 || typeof operation.role !== 'string' || operation.role.length > 256 || typeof operation.auditRole!=='string' || !operation.auditRole || operation.auditRole.length>120
      || !Number.isSafeInteger(operation.issuedAt) || !Number.isSafeInteger(operation.expiresAt) || operation.expiresAt <= operation.issuedAt || operation.expiresAt-operation.issuedAt > 30000
      || operation.sourceHash !== sha256Hex(operation.source).slice(0,16) || operation.replacementHash !== sha256Hex(operation.replacement).slice(0,16)
      || operation.payloadHash !== 'sha256:'+sha256Hex(JSON.stringify({templateId:operation.templateId,editorKey:operation.editorKey,editorInstanceId:operation.editorInstanceId,source:operation.source,replacement:operation.replacement}))) throw new Error('Invalid PDF whole-source replacement.');
    var state = advancedPdfEditorIdentityState(), marker = document.getElementById(operation.leaseId);
    var provenance = JSON.stringify([operation.leaseId,operation.intentId,operation.issuedAt,operation.expiresAt,operation.url,operation.role,operation.auditRole,operation.templateId,operation.editorKey,operation.editorInstanceId,operation.sourceHash,operation.replacementHash,operation.payloadHash]);
    var receipt = marker && WeakMap.prototype.get.call(state.captures, marker);
    if (operation.phase === 'release') {
      if (receipt && receipt.provenance === provenance) WeakMap.prototype.delete.call(state.captures, marker);
      return {kind:operation.kind,phase:'release',leaseId:operation.leaseId};
    }
    assertAdvancedPdfTemplateOperation(operation);
    var owner = marker && marker.parentNode, parent = owner && owner.parentNode, root = document.documentElement;
    function roleSignature(){return ['[data-role-name]','[data-ns-role]','[aria-label*="role" i]','[title*="role" i]','#spn_cRR_d1'].map(function(s){var n=document.querySelector(s);return n?[n.textContent,n.getAttribute('data-role-name'),n.getAttribute('data-ns-role'),n.getAttribute('aria-label'),n.getAttribute('title')].join('\n'):'';}).join('\n');}
    function guard(resolved) {
      assertDirectEnvelope(directEnvelope); assertAdvancedPdfTemplateOperation(operation);
      if (directEnvelope.expiresAt !== operation.expiresAt || Date.now()<operation.issuedAt || Date.now()>=operation.expiresAt || window.frameElement
        || document.documentElement!==root || !root.isConnected || !marker || !marker.isConnected || document.getElementById(operation.leaseId)!==marker
        || marker.parentNode!==owner || !owner || owner.id!=='nsp-pdf-formatter-diff-modal' || !owner.isConnected || owner.parentNode!==parent || !parent || !parent.isConnected
        || marker.getAttribute('data-nsp-pdf-role')!==operation.role || roleSignature()!==operation.role) throw new Error('PDF reviewed owner, role or absolute lifetime changed.');
      if (resolved) { var current=resolveAdvancedPdfEditor(operation.editorKey,operation.editorInstanceId); if(current.node!==resolved.node||current.editor!==resolved.editor)throw new Error('PDF native API changed.'); }
      if (receipt && (receipt.provenance!==provenance || receipt.owner!==owner || receipt.parent!==parent || receipt.root!==root || receipt.marker!==marker)) throw new Error('Original PDF capture ownership changed.');
    }
    guard();
    var resolved = resolveAdvancedPdfEditor(operation.editorKey,operation.editorInstanceId), before = await advancedPdfResolvedEditorValue(resolved);
    guard(resolved);
    if (typeof before!=='string' || before!==operation.source) throw new Error('Reviewed PDF source changed.');
    if (operation.phase==='capture') {
      if(receipt)throw new Error('PDF capture already exists or was consumed.');
      if(resolved.adapter==='ace' && (!resolved.editor.session || typeof resolved.editor.session.replace!=='function' || !window.ace || typeof window.ace.require!=='function'))throw new Error('Native Ace whole-source Range is unavailable.');
      if(resolved.adapter==='codemirror' && (typeof resolved.editor.replaceRange!=='function'||typeof resolved.editor.operation!=='function'))throw new Error('Native CodeMirror whole-source operation is unavailable.');
      guard(resolved);
      WeakMap.prototype.set.call(state.captures,marker,{provenance:provenance,marker:marker,owner:owner,parent:parent,root:root,node:resolved.node,api:resolved.editor,consumed:false});
      return {kind:operation.kind,phase:'capture',leaseId:operation.leaseId};
    }
    if(!receipt||receipt.consumed||receipt.node!==resolved.node||receipt.api!==resolved.editor)throw new Error('Fresh original PDF native capture is unavailable.');
    guard(resolved); receipt.consumed=true;
    try {
      if(resolved.adapter==='ace') {
        var Range=window.ace.require('ace/range').Range, lines=before.split('\n');
        if(typeof Range!=='function')throw new Error('Native Ace Range is unavailable.');
        var range=new Range(0,0,lines.length-1,lines[lines.length-1].length);
        var freshAce=await advancedPdfResolvedEditorValue(resolved); guard(resolved); if(freshAce!==before)throw new Error('Reviewed PDF source changed before native replacement.');
        await resolved.editor.session.replace(range,operation.replacement);
      } else if(resolved.adapter==='codemirror') {
        var cmLines=before.split('\n');
        await resolved.editor.operation(function(){var freshCm=resolved.editor.getValue();guard(resolved);if(freshCm!==before)throw new Error('Reviewed PDF source changed before native replacement.');return resolved.editor.replaceRange(operation.replacement,{line:0,ch:0},{line:cmLines.length-1,ch:cmLines[cmLines.length-1].length},'+nsp-pdf-format');});
      } else {
        var selection=resolved.editor.state.selection.main, spec={changes:{from:0,to:before.length,insert:operation.replacement},userEvent:'input.nsp-pdf-format'};
        if(Number.isSafeInteger(selection.anchor)&&Number.isSafeInteger(selection.head))spec.selection={anchor:Math.min(selection.anchor,operation.replacement.length),head:Math.min(selection.head,operation.replacement.length)};
        var freshCm6=resolved.editor.state.doc.toString(); guard(resolved); if(freshCm6!==before)throw new Error('Reviewed PDF source changed before native replacement.');
        await resolved.editor.dispatch(spec);
      }
      guard(resolved); var after=await advancedPdfResolvedEditorValue(resolved); guard(resolved);
      if(typeof after!=='string'||after!==operation.replacement)throw new Error('Native PDF replacement confirmation is unavailable.');
      return {kind:operation.kind,phase:'execute',leaseId:operation.leaseId,editorInstanceId:operation.editorInstanceId,beforeHash:operation.sourceHash,afterHash:sha256Hex(after).slice(0,16),beforeLength:before.length,afterLength:after.length,outcome:'applied'};
    } catch(error) { throw new Error('PDF native replacement effect may already have happened; no retry or rollback: '+String(error&&error.message||error)); }
  }

  async function runRecordEditorScopedWrite(operation) {
    var children = operation.operations, child = children && children[operation.index];
    var keys = ['kind','phase','leaseId','intentId','issuedAt','expiresAt','url','role','ownerHostId','actionId','auditOperation','target','marker','payloadHash','operations','index','markerFieldId'];
    if (Object.keys(operation).sort().join(',') !== keys.sort().join(',') || !child || !Array.isArray(children) || !children.length || children.length > 250
      || !Number.isSafeInteger(operation.index) || operation.index < 0 || !['capture','execute','release'].includes(operation.phase)
      || !/^nsp_re_[a-f0-9]{32}$/.test(operation.leaseId) || !/^hra2:[a-zA-Z0-9_:-]{1,255}$/.test(operation.intentId)
      || !Number.isSafeInteger(operation.issuedAt) || !Number.isSafeInteger(operation.expiresAt) || operation.expiresAt <= operation.issuedAt || operation.expiresAt-operation.issuedAt > 30000
      || !['','nsp-command-center'].includes(operation.ownerHostId)) throw new Error('Invalid Editor scope.');
    var payload = children.map(function(o) {
      if (!o || !['bodyField','sublistField','recordDelete'].includes(o.kind) || !/^[1-9][0-9]{0,19}$/.test(o.recordId) || !/^[a-zA-Z_][a-zA-Z0-9_]{0,99}$/.test(o.recordType)
        || o.url !== operation.url || o.recordId !== child.recordId || o.recordType !== child.recordType) throw new Error('Invalid Editor record target.');
      if (o.kind === 'recordDelete') return {kind:o.kind,recordId:o.recordId,recordType:o.recordType};
      if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,255}$/.test(o.fieldId) || typeof o.beforeValue !== 'string' || typeof o.afterValue !== 'string' || o.beforeValue.length > 100000 || o.afterValue.length > 100000
        || o.kind === 'sublistField' && (!/^[a-zA-Z_][a-zA-Z0-9_]{0,255}$/.test(o.sublistId) || !Number.isSafeInteger(o.line) || o.line < 0 || o.line > 100000)) throw new Error('Invalid Editor field target.');
      return {afterValue:o.afterValue,beforeValue:o.beforeValue,fieldId:o.fieldId,kind:o.kind,line:o.kind==='sublistField'?o.line:undefined,recordId:o.recordId,recordType:o.recordType,sublistId:o.kind==='sublistField'?o.sublistId:undefined};
    });
    if (operation.payloadHash !== 'sha256:'+sha256Hex(JSON.stringify(payload))) throw new Error('Editor sequence hash mismatch.');
    if (child.kind === 'recordDelete' && (children.length !== 1 || operation.actionId !== 'delete-disposable-record' || !/^NSP-UAT-[A-Za-z0-9-]+$/.test(operation.marker) || !/^[a-zA-Z_][a-zA-Z0-9_]{0,99}$/.test(operation.markerFieldId))) throw new Error('Invalid disposable Editor delete.');
    var host = operation.ownerHostId ? document.getElementById('nsp-command-center') : null, tree = host ? host.shadowRoot : operation.ownerHostId ? null : document;
    var marker = tree && tree.getElementById(operation.leaseId), owner = marker && marker.parentNode, parent = owner && owner.parentNode;
    var root = document.documentElement, frame = window.frameElement, hostParent = host && host.parentNode;
    var nodes = [root,marker,owner,parent,frame,host,hostParent,tree], unique = nodes.filter(function(n,i){return n && nodes.indexOf(n)===i;});
    var key = '__nspEditor_'+operation.leaseId+'_'+operation.index, progressKey='__nspEditorProgress_'+operation.leaseId;
    var provenance=JSON.stringify([operation.leaseId,operation.intentId,operation.issuedAt,operation.expiresAt,operation.payloadHash,operation.index,operation.actionId,operation.role,operation.marker,operation.markerFieldId,operation.ownerHostId,marker&&marker.getAttribute('data-nsp-editor-role')]);
    function primitive(node){var roles=[];nodes.forEach(function(n,i){if(n===node)roles.push(i);});return provenance+'|'+roles.join(',');}
    function cleanup(){unique.forEach(function(n){var d=Object.getOwnPropertyDescriptor(n,key);if(d&&d.value===primitive(n)&&d.configurable&&!d.enumerable)delete n[key];});}
    function response(){return {kind:'recordEditorLease',phase:operation.phase,leaseId:operation.leaseId,index:operation.index};}
    if(operation.phase==='release'){cleanup();return response();}
    var role=marker&&marker.getAttribute('data-nsp-editor-role'),invoked=false;
    function roleSignature(){return ['[data-role-name]','[data-ns-role]','[aria-label*="role" i]','[title*="role" i]','#spn_cRR_d1'].map(function(s){var n=document.querySelector(s);return n?[n.textContent,n.getAttribute('data-role-name'),n.getAttribute('data-ns-role'),n.getAttribute('aria-label'),n.getAttribute('title')].join('\n'):'';}).join('\n');}
    function guard(captured){
      assertDirectEnvelope(directEnvelope);
      if(location.href!==operation.url||Date.now()<operation.issuedAt||Date.now()>=operation.expiresAt||document.documentElement!==root||!root.isConnected
        ||!marker||!marker.isConnected||!tree||tree.getElementById(operation.leaseId)!==marker||marker.getAttribute('data-nsp-editor')!==operation.leaseId
        ||marker.parentNode!==owner||!owner||!owner.isConnected||owner.parentNode!==parent||!parent||!parent.isConnected
        ||host&&(!host.isConnected||document.getElementById('nsp-command-center')!==host||host.shadowRoot!==tree||host.parentNode!==hostParent)
        ||typeof role!=='string'||roleSignature()!==role||window.frameElement!==frame||frame&&(!frame.isConnected||frame.contentDocument!==document)
        ||new URL(location.href).searchParams.get('id')!==child.recordId)throw new Error('The reviewed Editor owner or target changed.');
      if(captured)unique.forEach(function(n){var d=Object.getOwnPropertyDescriptor(n,key);if(!d||d.value!==primitive(n)||!d.configurable||d.enumerable)throw new Error('Original Editor native ownership is unavailable.');});
    }
    guard(false);
    if(operation.phase==='capture'){
      var progress=Object.getOwnPropertyDescriptor(marker,progressKey);
      if(!progress&&operation.index===0)Object.defineProperty(marker,progressKey,{value:operation.intentId+':0',configurable:true,writable:true,enumerable:false});
      else if(!progress||progress.value!==operation.intentId+':'+operation.index||!progress.configurable||progress.enumerable)throw new Error('Editor sequence was already consumed or reordered.');
      unique.forEach(function(n){if(key in n||!Object.isExtensible(n))throw new Error('Editor capture unavailable.');});
      try{unique.forEach(function(n){Object.defineProperty(n,key,{value:primitive(n),configurable:true,enumerable:false});});guard(true);return response();}catch(e){cleanup();throw e;}
    }
    function nextGuard(){guard(true);}
    async function nativeGuard(){
      nextGuard();
      if(typeof window.nlapiGetRecordId==='function'){var id=await Promise.resolve(window.nlapiGetRecordId());nextGuard();if(String(id)!==child.recordId)throw new Error('Native record id changed.');}
      if(typeof window.nlapiGetRecordType==='function'){var type=await Promise.resolve(window.nlapiGetRecordType());nextGuard();if(String(type)!==child.recordType)throw new Error('Native record type changed.');}
    }
    async function read(call){await nativeGuard();nextGuard();var result=await Promise.resolve(call());await nativeGuard();nextGuard();if(result===undefined||result===null)throw new Error('Native Editor read is unavailable.');return result;}
    async function mutate(call){await nativeGuard();nextGuard();invoked=true;var result=await Promise.resolve(call());await nativeGuard();nextGuard();if(result===false)throw new Error('Native Editor mutation rejected; effects may be partial.');return result;}
    function fieldValue(v){if(typeof v!=='string'&&typeof v!=='number'&&typeof v!=='boolean')throw new Error('Native field value cannot be verified.');return String(v);}
    try{
      nextGuard();var progress=Object.getOwnPropertyDescriptor(marker,progressKey);if(!progress||progress.value!==operation.intentId+':'+operation.index)throw new Error('Editor sequence already consumed.');
      marker[progressKey]=operation.intentId+':pending:'+operation.index;
      var module=null;
      // A present loader failure is not proof that a capability is absent.
      if(typeof window.require==='function') {module=await tryLoadModule('N/record');nextGuard();}
      var use2=!!module && typeof module.load==='function' && (child.kind==='bodyField'?typeof module.submitFields==='function':child.kind==='recordDelete'?typeof module.delete==='function':true);
      nextGuard();
      await nativeGuard();nextGuard();
      var path=use2?'2.x':'1.0',record,observed,submitted;
      async function load(){return read(function(){return use2?module.load({id:child.recordId,type:child.recordType,isDynamic:false}):window.nlapiLoadRecord(child.recordType,child.recordId);});}
      async function body(id){if(use2){var loaded=await load();if(typeof loaded.getValue!=='function')throw new Error('Native getValue unavailable.');return fieldValue(await read(function(){return loaded.getValue({fieldId:id});}));}
        if(typeof window.nlapiLookupField==='function')return fieldValue(await read(function(){return window.nlapiLookupField(child.recordType,child.recordId,id);}));
        var loaded=await load();if(typeof loaded.getFieldValue!=='function')throw new Error('Native getFieldValue unavailable.');return fieldValue(await read(function(){return loaded.getFieldValue(id);}));}
      if(child.kind==='bodyField'){
        if(!use2&&typeof window.nlapiSubmitField!=='function')throw new Error('Native body submit unavailable.');
        observed=await body(child.fieldId);nextGuard();if(observed!==child.beforeValue)throw new Error('Current field value changed before submit.');
        var values={};values[child.fieldId]=child.afterValue;
        submitted=await mutate(function(){return use2?module.submitFields({id:child.recordId,type:child.recordType,values:values,options:{enableSourcing:false,ignoreMandatoryFields:true}}):window.nlapiSubmitField(child.recordType,child.recordId,child.fieldId,child.afterValue,false);});
        if(submitted!==undefined&&submitted!==null&&String(submitted)!==child.recordId)throw new Error('Native persistence acknowledgement is unknown.');
        if(await body(child.fieldId)!==child.afterValue)throw new Error('Fresh persisted field value does not confirm the change.');
      }else if(child.kind==='sublistField'){
        if(!use2&&(typeof window.nlapiLoadRecord!=='function'||typeof window.nlapiSubmitRecord!=='function'))throw new Error('Native sublist persistence unavailable.');
        record=await load();nextGuard();
        var get=use2?'getSublistValue':'getLineItemValue',set=use2?'setSublistValue':'setLineItemValue';
        if(typeof record[get]!=='function'||typeof record[set]!=='function'||use2&&typeof record.save!=='function')throw new Error('Native sublist APIs unavailable.');
        var params={fieldId:child.fieldId,line:child.line,sublistId:child.sublistId};
        observed=fieldValue(await read(function(){return use2?record.getSublistValue(params):record.getLineItemValue(child.sublistId,child.fieldId,child.line+1);}));
        if(observed!==child.beforeValue)throw new Error('Current sublist value changed before submit.');
        await mutate(function(){return use2?record.setSublistValue({fieldId:child.fieldId,line:child.line,sublistId:child.sublistId,value:child.afterValue}):record.setLineItemValue(child.sublistId,child.fieldId,child.line+1,child.afterValue);});
        if(fieldValue(await read(function(){return use2?record.getSublistValue(params):record.getLineItemValue(child.sublistId,child.fieldId,child.line+1);}))!==child.afterValue)throw new Error('Native setter did not confirm its state.');
        submitted=await mutate(function(){return use2?record.save({enableSourcing:false,ignoreMandatoryFields:true}):window.nlapiSubmitRecord(record,false,true);});
        if(String(submitted)!==child.recordId)throw new Error('Native save persistence is unknown.');
        var fresh=await load();if(typeof fresh[get]!=='function'||fieldValue(await read(function(){return use2?fresh.getSublistValue(params):fresh.getLineItemValue(child.sublistId,child.fieldId,child.line+1);}))!==child.afterValue)throw new Error('Fresh saved sublist state differs.');
      }else{
        if(!use2&&typeof window.nlapiDeleteRecord!=='function')throw new Error('Native delete unavailable.');
        var observedMarker=(await body(operation.markerFieldId)).match(/\bNSP-UAT-\d{8}-\d{4}-[a-z0-9-]+\b/i);
        if(!observedMarker||observedMarker[0]!==operation.marker)throw new Error('Disposable record marker changed.');
        submitted=await mutate(function(){return use2?module.delete({id:child.recordId,type:child.recordType}):window.nlapiDeleteRecord(child.recordType,child.recordId);});
        if(String(submitted)!==child.recordId)throw new Error('Native deletion has no exact acknowledgement; outcome unknown.');
      }
      nextGuard();marker[progressKey]=operation.intentId+':'+(operation.index+1);
      var result={afterValue:child.kind==='recordDelete'?'':child.afterValue,beforeValue:child.kind==='recordDelete'?'':child.beforeValue,capabilityPath:path,fieldId:child.kind==='recordDelete'?'':child.fieldId,kind:child.kind,recordId:child.recordId,recordType:child.recordType};
      if(child.kind==='sublistField'){result.line=child.line;result.sublistId=child.sublistId;result.submittedId=String(submitted);}return result;
    }catch(error){throw new Error((error&&error.message||'Editor native failure.')+(invoked?' A native operation was invoked; effects may be partial or unknown. No fallback or rollback was attempted.':''));}
    finally{cleanup();}
  }

  async function runAutomatedStringIdApply(operation) {
    var expectedKeys = ['kind','phase','leaseId','intentId','issuedAt','expiresAt','url','fieldId','nameId','nameValue','beforeValue','value','valueHash','payloadHash','role','ownerHostId'];
    if (Object.keys(operation).sort().join(',') !== expectedKeys.sort().join(',') || !['capture','execute','release'].includes(operation.phase)
      || !/^nsp_sid_[a-f0-9]{32}$/.test(operation.leaseId) || !/^hra2:[a-zA-Z0-9_:-]{1,255}$/.test(operation.intentId)
      || !Number.isSafeInteger(operation.issuedAt) || !Number.isSafeInteger(operation.expiresAt) || operation.expiresAt <= operation.issuedAt || operation.expiresAt - operation.issuedAt > 6000
      || directEnvelope.expiresAt !== operation.expiresAt || !/^[a-zA-Z_][a-zA-Z0-9_-]{0,255}$/.test(operation.fieldId) || !/^[a-zA-Z_][a-zA-Z0-9_-]{0,255}$/.test(operation.nameId)
      || operation.fieldId === operation.nameId || typeof operation.nameValue !== 'string' || !operation.nameValue.trim() || operation.nameValue.length > 10000
      || typeof operation.beforeValue !== 'string' || operation.beforeValue.trim() !== '' || typeof operation.value !== 'string' || !/^[a-z0-9_]{1,60}$/.test(operation.value)
      || typeof operation.role !== 'string' || operation.role.length > 256 || !['','nsp-command-center'].includes(operation.ownerHostId)
      || operation.valueHash !== hashFileWriteContents(operation.fieldId + '\n' + operation.value + '\n' + operation.value)
      || operation.payloadHash !== 'sha256:' + sha256Hex(JSON.stringify({ afterValue: operation.value, beforeValue: operation.beforeValue, fieldId: operation.fieldId }))) throw new Error('Invalid String ID application.');
    function control(id) {
      var nodes = document.querySelectorAll('[id="' + id + '"]'), node = nodes[0];
      return nodes.length === 1 && node && node.tagName === 'INPUT' && node.type !== 'hidden' && !node.disabled && !node.readOnly ? node : null;
    }
    var host = operation.ownerHostId ? document.getElementById(operation.ownerHostId) : null, tree = operation.ownerHostId ? host && host.shadowRoot : document, hostParent = host && host.parentNode;
    var root = document.documentElement, marker = tree && tree.getElementById(operation.leaseId), owner = marker && marker.parentNode, parent = owner && owner.parentNode;
    var name = control(operation.nameId), target = control(operation.fieldId), frame = window.frameElement;
    var nodes = [root, marker, owner, parent, name, target, frame, host, hostParent, tree], unique = nodes.filter(function(node, index) { return node && nodes.indexOf(node) === index; });
    var key = '__nspStringId_' + operation.leaseId, provenance = JSON.stringify([operation.leaseId, operation.intentId, operation.issuedAt, operation.expiresAt, operation.fieldId, operation.nameId, operation.nameValue, operation.beforeValue, operation.valueHash, operation.payloadHash, operation.role, operation.ownerHostId]);
    function primitive(node) { var roles = []; nodes.forEach(function(candidate, index) { if (candidate === node) roles.push(index); }); return provenance + '|' + roles.join(','); }
    function cleanup() { unique.forEach(function(node) { var property = Object.getOwnPropertyDescriptor(node, key); if (property && property.value === primitive(node) && property.configurable === true && property.enumerable === false) delete node[key]; }); }
    function response(applied) { return { kind: 'automatedStringIdApply', phase: operation.phase, leaseId: operation.leaseId, fieldId: operation.fieldId, value: applied ? operation.value : operation.beforeValue, applied: applied }; }
    if (operation.phase === 'release') { cleanup(); return response(false); }
    function roleSignature() {
      return ['[data-role-name]', '[data-ns-role]', '[aria-label*="role" i]', '[title*="role" i]', '#spn_cRR_d1'].map(function(selector) {
        var node = document.querySelector(selector); return node ? [node.textContent, node.getAttribute('data-role-name'), node.getAttribute('data-ns-role'), node.getAttribute('aria-label'), node.getAttribute('title')].join('\n') : '';
      }).join('\n');
    }
    var role = marker && marker.getAttribute('data-nsp-sid-role'), effect = false;
    function guard(captured) {
      assertDirectEnvelope(directEnvelope);
      if (window.location.href !== operation.url || Date.now() < operation.issuedAt || Date.now() >= operation.expiresAt || document.documentElement !== root || !root.isConnected
        || !marker || !marker.isConnected || !tree || tree.getElementById(operation.leaseId) !== marker || marker.getAttribute('data-nsp-sid') !== operation.leaseId
        || operation.ownerHostId && (!host || !host.isConnected || document.getElementById(operation.ownerHostId) !== host || host.shadowRoot !== tree || host.parentNode !== hostParent || !hostParent || !hostParent.isConnected)
        || marker.parentNode !== owner || !owner || !owner.isConnected || owner.parentNode !== parent || !parent || !parent.isConnected
        || !name || !target || control(operation.nameId) !== name || control(operation.fieldId) !== target || !name.isConnected || !target.isConnected
        || name.value !== operation.nameValue || (!effect && target.value !== operation.beforeValue) || typeof role !== 'string' || role.length > 16384 || roleSignature() !== role
        || window.frameElement !== frame || frame && (!frame.isConnected || frame.contentDocument !== document)) throw new Error('The reviewed String ID lifetime or source changed.');
      if (captured) unique.forEach(function(node) { var property = Object.getOwnPropertyDescriptor(node, key); if (!property || property.value !== primitive(node) || property.configurable !== true || property.enumerable !== false) throw new Error('Original native String ID controls are unavailable.'); });
    }
    guard(false);
    if (operation.phase === 'capture') {
      unique.forEach(function(node) { if (key in node || !Object.isExtensible(node)) throw new Error('String ID capture is unavailable.'); });
      try { unique.forEach(function(node) { Object.defineProperty(node, key, { value: primitive(node), configurable: true, enumerable: false }); }); guard(true); return response(false); }
      catch (error) { cleanup(); throw error; }
    }
    try {
      guard(true);
      var record = null, nativeGet, nativeSet;
      if (typeof window.nlapiGetFieldValue === 'function' && typeof window.nlapiSetFieldValue === 'function') {
        nativeGet = function(id) { return window.nlapiGetFieldValue(id); };
        nativeSet = function() { return window.nlapiSetFieldValue(operation.fieldId, operation.value, true, true); };
      } else {
        record = await getFieldHelpCurrentRecord(function() { guard(true); }); guard(true);
        if (!record || typeof record.getValue !== 'function' || typeof record.setValue !== 'function') throw new Error('A supported current native form is unavailable.');
        nativeGet = function(id) { return record.getValue({ fieldId: id }); };
        nativeSet = function() { return record.setValue({ fieldId: operation.fieldId, value: operation.value, ignoreFieldChange: false }); };
      }
      var source = await Promise.resolve(nativeGet(operation.nameId)); guard(true);
      var before = await Promise.resolve(nativeGet(operation.fieldId)); guard(true);
      if (source !== operation.nameValue || before !== operation.beforeValue || typeof before !== 'string' || before.trim() !== '') throw new Error('Native Name or Script ID changed before application.');
      guard(true); effect = true;
      var applied = await Promise.resolve(nativeSet()); guard(true);
      if (applied === false) throw new Error('Native setter rejected the proposed ID; an effect may already have happened.');
      var observed = await Promise.resolve(nativeGet(operation.fieldId)); guard(true);
      if (observed !== operation.value || target.value !== operation.value) throw new Error('Native String ID did not confirm the proposal; an effect may already have happened.');
      return response(true);
    } catch (error) {
      if (effect) throw new Error((error && error.message || 'String ID confirmation failed.') + ' A native effect may already have happened.');
      throw error;
    } finally { cleanup(); }
  }

  async function runFieldHelpScopedWrite(operation) {
    var child = operation.mutation;
    if (operation.featureId !== 'advanced-field-help-panel' || !child || child.url !== operation.url
      || Object.keys(operation).length !== 11 || !['capture', 'execute', 'release'].includes(operation.phase)
      || !/^nsp_fh_[a-f0-9]{32}$/.test(operation.leaseId) || operation.markerId !== operation.leaseId
      || typeof operation.intentId !== 'string' || !/^hra2:[a-zA-Z0-9_:-]{1,255}$/.test(operation.intentId)
      || operation.payloadHash !== 'sha256:' + sha256Hex(JSON.stringify(child))
      || !['fieldHelpSetValue', 'fieldHelpSetMandatory', 'fieldHelpSetDisabled', 'fieldHelpViewValue'].includes(child.kind)
      || !/^[a-zA-Z_][a-zA-Z0-9_]{0,255}$/.test(child.fieldId)
      || !Number.isSafeInteger(operation.issuedAt) || !Number.isSafeInteger(operation.expiresAt)
      || operation.expiresAt <= operation.issuedAt || operation.expiresAt - operation.issuedAt > 5000) throw new Error('Invalid scoped Field Help request.');
    var provenanceKey = '__nspFieldHelp_' + operation.leaseId;
    var provenanceAttribute = 'data-nsp-fh-' + operation.leaseId;
    function urlsMatch(a, b) {
      if (a === b) return true;
      try {
        var u1 = new URL(a); var u2 = new URL(b);
        return u1.origin === u2.origin && u1.pathname === u2.pathname && u1.search === u2.search;
      } catch (e) { return false; }
    }
    if (operation.phase === 'release') {
      assertDirectEnvelope(directEnvelope); assertSamePage(operation);
      if (!urlsMatch(window.location.href, operation.url) || Date.now() < operation.issuedAt || Date.now() >= operation.expiresAt) throw new Error('Field Help release expired or changed page.');
      var candidates = document.querySelectorAll('input, select, textarea, [id$="_val"]');
      if (candidates.length > 10000) throw new Error('Field Help native metadata cleanup is unavailable.');
      Array.from(candidates).forEach(function(node) {
        var descriptor = Object.getOwnPropertyDescriptor(node, provenanceKey);
        if (descriptor && descriptor.value === operation.leaseId && descriptor.configurable && descriptor.enumerable === false) {
          delete node[provenanceKey];
          if (node.getAttribute(provenanceAttribute) === operation.leaseId) node.removeAttribute(provenanceAttribute);
        }
      });
      return { kind: 'fieldHelpLease', phase: 'release', leaseId: operation.leaseId };
    }
    var marker = document.getElementById(operation.markerId);
    var root = document.documentElement;
    function nativeControl() {
      var node = document.getElementById(child.fieldId);
      if (node && ['INPUT', 'SELECT', 'TEXTAREA'].includes(node.tagName)) return node;
      var input = document.querySelector(
        'input#' + escapeCssIdentifier(child.fieldId) + ', select#' + escapeCssIdentifier(child.fieldId) + ', textarea#' + escapeCssIdentifier(child.fieldId) + ', input[name="' + escapeCssAttribute(child.fieldId) + '"], select[name="' + escapeCssAttribute(child.fieldId) + '"], textarea[name="' + escapeCssAttribute(child.fieldId) + '"], input[id^="hddn_' + escapeCssIdentifier(child.fieldId) + '"]'
      );
      if (input) return input;
      var named = document.querySelectorAll('[name="' + escapeCssAttribute(child.fieldId) + '"]');
      if (named.length > 0) {
        var inputElement = Array.from(named).find(function (el) { return ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName); });
        if (inputElement) return inputElement;
        if (named.length === 1) return named[0];
      }
      return node || (child.kind === 'fieldHelpViewValue' ? document.getElementById(child.fieldId + '_val') : null);
    }
    var control = nativeControl();
    if (!control || !['INPUT', 'SELECT', 'TEXTAREA'].includes(control.tagName)
      && !(child.kind === 'fieldHelpViewValue' && control.id === child.fieldId + '_val')) throw new Error('Exact native Field Help control is unavailable.');
    var display = findFieldHelpDisplayInput(child.fieldId);
    var displayCandidates = document.querySelectorAll('input[name="inpt_' + child.fieldId + '"], input[id^="inpt_' + child.fieldId + '"], #' + child.fieldId + '_fs input[role="combobox"]');
    if (!display && displayCandidates.length > 1) throw new Error('Exact native Field Help display is unavailable.');
    function anchorSignature() {
      return JSON.stringify([control, display].map(function(node) { return node ? [node.tagName, node.getAttribute('id'), node.getAttribute('name'), node.getAttribute('type')] : null; }));
    }
    var anchors = marker && marker.getAttribute('data-nsp-field-help-anchors');
    var frame = null;
    try { frame = window.frameElement; } catch (e) { frame = null; }
    function currentFrame() {
      try { return window.frameElement; } catch (e) { return null; }
    }
    function roleSignature() {
      return ['[data-role-name]', '[data-ns-role]', '[aria-label*="role" i]', '[title*="role" i]', '#spn_cRR_d1'].map(function (selector) {
        var node = document.querySelector(selector); return node ? [node.textContent, node.getAttribute('data-role-name'), node.getAttribute('data-ns-role'), node.getAttribute('aria-label'), node.getAttribute('title')].join('\n') : '';
      }).join('\n');
    }
    var role = marker && marker.getAttribute('data-nsp-field-help-role');
    if (typeof role !== 'string' || role.length > 16384) throw new Error('Original Field Help role is unavailable.');
    var effectStarted = false;
    function markEffect() { effectStarted = true; }
    function assertOwner() {
      assertDirectEnvelope(directEnvelope);
      assertSamePage(operation);
      if (!urlsMatch(window.location.href, operation.url) || Date.now() < operation.issuedAt || Date.now() >= operation.expiresAt || !marker || !marker.isConnected
        || document.getElementById(operation.markerId) !== marker || marker.getAttribute('data-nsp-field-help-lease') !== operation.leaseId
        || document.documentElement !== root || nativeControl() !== control || findFieldHelpDisplayInput(child.fieldId) !== display
        || anchorSignature() !== anchors || marker.getAttribute('data-nsp-field-help-anchors') !== anchors
        || control && !control.isConnected || display && !display.isConnected || roleSignature() !== role
        || currentFrame() !== frame || (frame && (!frame.isConnected || frame.contentDocument !== document))) {
        throw new Error('Field Help lifetime was revoked or its exact target changed.');
      }
    }
    assertOwner();
    var nativeNodes = display && display !== control ? [control, display] : [control];
    if (operation.phase === 'capture') {
      nativeNodes.forEach(function(node) {
        if (provenanceKey in node || !Object.isExtensible(node)) throw new Error('Native Field Help provenance is unavailable.');
      });
      assertOwner();
      try {
        nativeNodes.forEach(function(node) {
          assertOwner();
          Object.defineProperty(node, provenanceKey, { value: operation.leaseId, configurable: true, enumerable: false });
          node.setAttribute(provenanceAttribute, operation.leaseId);
        });
        assertOwner();
        return { kind: 'fieldHelpLease', phase: 'capture', leaseId: operation.leaseId };
      } catch (error) {
        nativeNodes.forEach(function(node) {
          var owned = Object.getOwnPropertyDescriptor(node, provenanceKey);
          if (owned && owned.value === operation.leaseId && owned.configurable && owned.enumerable === false) delete node[provenanceKey];
          if (node.getAttribute(provenanceAttribute) === operation.leaseId) node.removeAttribute(provenanceAttribute);
        });
        throw error;
      }
    }
    var assertLeaseOwner = assertOwner;
    function assertCapturedOwner() {
      assertLeaseOwner();
      nativeNodes.forEach(function(node) {
        var owned = Object.getOwnPropertyDescriptor(node, provenanceKey);
        if (!owned || owned.value !== operation.leaseId || owned.enumerable !== false || owned.configurable !== true
          || node.getAttribute(provenanceAttribute) !== operation.leaseId) throw new Error('Original native Field Help instance is unavailable.');
      });
    }
    assertOwner = assertCapturedOwner;
    try {
    if (child.kind === 'fieldHelpSetValue') return await runFieldHelpSetValue(child, assertOwner, markEffect);
    if (child.kind === 'fieldHelpSetMandatory') return await runFieldHelpSetMandatory(child, assertOwner, markEffect);
    if (child.kind === 'fieldHelpSetDisabled') return await runFieldHelpSetDisabled(child, assertOwner, markEffect);
    if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,99}$/.test(child.recordType) || !/^[1-9][0-9]{0,19}$/.test(child.recordId)
      || typeof child.beforeValue !== 'string' || typeof child.value !== 'string'
      || hashFileWriteContents(child.fieldId + '\n' + child.value + '\n') !== child.valueHash) throw new Error('Invalid Field Help View target or value.');
    var module;
    try { module = await tryLoadModule('N/record'); }
    catch (error) { assertOwner(); module = null; }
    assertOwner();
    var capability = module && typeof module.load === 'function' && typeof module.submitFields === 'function' ? '2.x' : '1.0';
    async function readStored() {
      assertOwner();
      var value;
      if (capability === '2.x') {
        var loaded = await Promise.resolve(module.load({ type: child.recordType, id: child.recordId, isDynamic: false }));
        assertOwner();
        if (!loaded || typeof loaded.getValue !== 'function') throw new Error('Stored field getter is unavailable. A native effect may already have happened.');
        value = await Promise.resolve(loaded.getValue({ fieldId: child.fieldId }));
      } else {
        if (typeof window.nlapiLookupField !== 'function') throw new Error('Stored field getter is unavailable. No write was dispatched.');
        value = await Promise.resolve(window.nlapiLookupField(child.recordType, child.recordId, child.fieldId));
      }
      assertOwner();
      if (value === null || typeof value === 'undefined') throw new Error('Stored field confirmation is unavailable. A native effect may already have happened.');
      return normalizeValue(value);
    }
    var before = await readStored();
    assertOwner();
    if (before !== child.beforeValue) throw new Error('Stored field value changed before submission.');
    if (capability === '2.x') {
      var values = {}; values[child.fieldId] = child.value;
      assertOwner();
      markEffect();
      await Promise.resolve(module.submitFields({ type: child.recordType, id: child.recordId, values: values, options: { enableSourcing: false, ignoreMandatoryFields: true } }));
    } else {
      if (typeof window.nlapiSubmitField !== 'function') throw new Error('Stored field setter is unavailable. No write was dispatched.');
      assertOwner();
      markEffect();
      await Promise.resolve(window.nlapiSubmitField(child.recordType, child.recordId, child.fieldId, child.value, false));
    }
    assertOwner();
    var after = await readStored();
    assertOwner();
    if (after !== child.value) throw new Error('Stored field did not confirm the requested change. A native effect may already have happened.');
    return { kind: 'bodyField', fieldId: child.fieldId, recordType: child.recordType, recordId: child.recordId, beforeValue: before, afterValue: after, capabilityPath: capability };
    } catch (error) {
      var reason = error instanceof Error ? error.message : String(error);
      throw new Error(reason + (effectStarted && !/native effect may already/i.test(reason) ? ' A native effect may already have happened.' : ''));
    } finally {
      // This callback still holds the exact original nodes, including detached
      // ones. Restoration has no native write and does not renew the lease.
      nativeNodes.forEach(function(node) {
        var owned = Object.getOwnPropertyDescriptor(node, provenanceKey);
        if (owned && owned.value === operation.leaseId && owned.configurable && owned.enumerable === false) {
          delete node[provenanceKey];
          if (node.getAttribute(provenanceAttribute) === operation.leaseId) node.removeAttribute(provenanceAttribute);
        }
      });
    }
  }

  async function runRecordEditSaveNative(operation) {
    assertSamePage(operation);
    var apiMode = operation.mode === 'api', controlStep = apiMode ? 'edit' : operation.step;
    if (apiMode && (operation.step !== 'save' || /^(?:t|true|1)$/i.test(new URL(operation.binding.contentUrl).searchParams.get('e') || '') || /\/edit(?:\/|$)/i.test(new URL(operation.binding.contentUrl).pathname))) throw new Error('API resave requires a record view.');
    var host = document, hostRoot = host.documentElement, hostBody = host.body;
    var frames = host.querySelectorAll('iframe#classicIframe');
    if (frames.length > 1) throw new Error('Record document is ambiguous.');
    var frame = frames.length ? frames[0] : null, doc = frame ? frame.contentDocument : host;
    var owner = doc && doc.defaultView, root = doc && doc.documentElement, body = doc && doc.body;
    var selector = '[data-nsp-record-action-lease="' + operation.leaseId + '"]';
    var controls = doc && doc.querySelectorAll(selector), control = controls && controls.length === 1 ? controls[0] : null;
    var form = control && control.form, onclick = control && control.onclick, onsubmit = form && form.onsubmit;
    var apiKey = '__nspRecordResave_' + operation.leaseId;
    var apiProvenance = JSON.stringify([operation.url, operation.binding, operation.auditId, operation.token, operation.leaseId, operation.controlHash, operation.expiresAt]);
    var apiSlot = apiMode && Object.getOwnPropertyDescriptor(owner, apiKey);
    function clearApiSlot(slot) {
      if (Object.getOwnPropertyDescriptor(owner, apiKey)?.value === slot) { clearTimeout(slot.timer); delete owner[apiKey]; }
    }
    if (apiMode && operation.phase === 'release') {
      if (apiSlot && apiSlot.value && apiSlot.value.provenance === apiProvenance) clearApiSlot(apiSlot.value);
      return { kind: operation.kind, step: 'save', phase: 'release', leaseId: operation.leaseId, outcome: 'released' };
    }

    function current() {
      assertSamePage(operation);
      if (!owner || !body || !body.isConnected || owner.document !== doc || doc.documentElement !== root || doc.body !== body
        || host.defaultView.location.href !== operation.url
        || host.documentElement !== hostRoot || host.body !== hostBody || owner.location.href !== operation.binding.contentUrl
        || new URL(owner.location.href).origin !== new URL(operation.url).origin || Date.now() >= operation.expiresAt
        || !control || !control.isConnected || control.ownerDocument !== doc || control.getAttribute('data-nsp-record-action-lease') !== operation.leaseId
        || control.form !== form || control.onclick !== onclick || (form && form.onsubmit !== onsubmit)
        || (frame && (!frame.isConnected || frame.contentDocument !== doc || frame.contentWindow !== owner
          || new URL(frame.getAttribute('src') || '', operation.url).href !== operation.binding.contentUrl))) throw new Error('Record action lifetime changed.');
      if (!control.matches('button,input[type="button"],input[type="submit"],a,oj-button')
        || control.closest('[data-nsp-injected],[data-nsp-shadow-surface],[data-nsp-placement-slot]')) throw new Error('Record action is not native.');
      for (var node = control; node; node = node.parentElement) {
        var style = owner.getComputedStyle(node);
        if (node.hidden || node.hasAttribute('disabled') || node.getAttribute('aria-disabled') === 'true' || node.getAttribute('aria-hidden') === 'true'
          || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') throw new Error('Record action is unavailable.');
      }
      var label = (control.getAttribute('aria-label') || (control.tagName === 'INPUT' ? control.value : control.textContent) || control.title || '').trim();
      if (!(controlStep === 'edit' ? /^(edit|modifier)$/i : /^(save|enregistrer)$/i).test(label)) throw new Error('Record action identity is ambiguous.');
      var fingerprint = JSON.stringify([controlStep, control.tagName, control.id, control.getAttribute('name'), control.getAttribute('type'), label,
        control.getAttribute('onclick'), form && form.id, form && form.getAttribute('action'), form && form.getAttribute('method'), form && form.getAttribute('onsubmit')]);
      if (sha256Hex(fingerprint) !== operation.controlHash) throw new Error('Record control configuration changed.');
    }
    current();
    if (apiMode && operation.phase === 'execute') {
      var slot = apiSlot && apiSlot.value;
      if (!slot || slot.provenance !== apiProvenance || slot.control !== control || slot.root !== root || slot.hostRoot !== hostRoot
        || slot.doc !== doc || slot.body !== body || slot.hostBody !== hostBody || slot.frame !== frame || slot.form !== form
        || slot.onclick !== onclick || slot.onsubmit !== onsubmit
        || !slot.loaded || slot.expiresAt <= Date.now()) throw new Error('Prepared API record is unavailable.');
      var liveUser = slot.runtime.getCurrentUser(), liveRecord = slot.recordModule.get(), expectedSave = operation.binding;
      if (String(slot.runtime.accountId) !== expectedSave.accountId || String(liveUser && liveUser.role) !== expectedSave.roleId
        || String(liveRecord && liveRecord.type) !== expectedSave.recordType || String(liveRecord && liveRecord.id) !== expectedSave.recordId
        || String(slot.loaded.type) !== expectedSave.recordType || String(slot.loaded.id) !== expectedSave.recordId) throw new Error('Prepared API identity changed.');
      current();
      clearApiSlot(slot);
      control.removeAttribute('data-nsp-record-action-lease');
      // The background claimed this Save after loading. Never retry an unacknowledged return.
      var acknowledgedId = await slot.loaded.save.promise({ enableSourcing: false, ignoreMandatoryFields: false });
      if (String(acknowledgedId) !== expectedSave.recordId) throw new Error('API save acknowledgement did not match the record.');
      return { kind: operation.kind, step: 'save', phase: 'execute', leaseId: operation.leaseId, outcome: 'saved', recordId: String(acknowledgedId) };
    }
    var loader = typeof owner.require === 'function' ? owner.require : owner.__nspRequire;
    if (typeof loader !== 'function') throw new Error('Record runtime is unavailable.');
    var modules = await new Promise(function (resolve, reject) {
      var settled = false, timer = setTimeout(function () { finish(new Error('Record runtime timed out.')); }, Math.max(1, operation.expiresAt - Date.now()));
      function finish(error, result) { if (settled) return; settled = true; clearTimeout(timer); if (error) reject(error); else resolve(result); }
      try { loader(apiMode ? ['N/runtime', 'N/currentRecord', 'N/record'] : ['N/runtime', 'N/currentRecord'], function (runtime, record, api) { finish(null, [runtime, record, api]); }, function (error) { finish(error); }); }
      catch (error) { finish(error); }
    });
    current();
    var runtime = modules[0], record = modules[1].get(), user = runtime.getCurrentUser(), expected = operation.binding;
    if (String(runtime.accountId) !== expected.accountId || String(user && user.role) !== expected.roleId
      || String(record && record.type) !== expected.recordType || String(record && record.id) !== expected.recordId) throw new Error('Record account, role, type or id changed.');
    current();
    if (apiMode) {
      if (operation.phase !== 'prepare' || apiSlot) throw new Error('API preparation is missing or already reserved.');
      var recordApi = modules[2];
      if (!recordApi || !recordApi.load || typeof recordApi.load.promise !== 'function') throw new Error('Asynchronous record API is unavailable.');
      var prepared = { provenance: apiProvenance, expiresAt: operation.expiresAt, root: root, hostRoot: hostRoot, control: control,
        doc: doc, body: body, hostBody: hostBody, frame: frame, form: form, onclick: onclick, onsubmit: onsubmit,
        runtime: runtime, recordModule: modules[1], loaded: null, timer: null };
      Object.defineProperty(owner, apiKey, { configurable: true, value: prepared });
      prepared.timer = setTimeout(function () { clearApiSlot(prepared); }, Math.max(1, operation.expiresAt - Date.now()));
      try {
        var loaded = await recordApi.load.promise({ type: expected.recordType, id: expected.recordId, isDynamic: false });
        current();
        if (Object.getOwnPropertyDescriptor(owner, apiKey)?.value !== prepared || String(loaded && loaded.type) !== expected.recordType
          || String(loaded && loaded.id) !== expected.recordId || !loaded.save || typeof loaded.save.promise !== 'function') throw new Error('Loaded API record changed or save is unavailable.');
        prepared.loaded = loaded;
        return { kind: operation.kind, step: 'save', phase: 'prepare', leaseId: operation.leaseId, outcome: 'prepared' };
      } catch (error) { clearApiSlot(prepared); throw error; }
    }
    // Consume the document lease before delegation. Native validation may veto
    // this click; dispatch never establishes that a server save succeeded.
    control.removeAttribute('data-nsp-record-action-lease');
    control.click();
    return { kind: operation.kind, step: operation.step, leaseId: operation.leaseId, outcome: 'delegated-unobservable' };
  }

  async function runOperation(operation) {
    if (operation && operation.kind === 'recordEditSaveNative') return runRecordEditSaveNative(operation);
    if (operation.kind === 'recordEditorScopedWrite') return runRecordEditorScopedWrite(operation);
    if (operation.kind === 'automatedStringIdApply') return runAutomatedStringIdApply(operation);
    if (operation.kind === 'fieldHelpScopedWrite') return runFieldHelpScopedWrite(operation);
    if (!operation || typeof operation !== 'object') throw new Error('Missing write operation.');
    if (operation.kind === 'bundleDropdown') return runBundleDropdown(operation);
    if (operation.kind === 'fsmConfigurationUpdateWithBackup' || operation.kind === 'fsmConfigurationCreateVersion' || operation.kind === 'fsmConfigurationActivate') return runFsmMutation(operation);
    if (operation.kind === 'advancedPdfEditorInsert') return runAdvancedPdfEditorInsert(operation);
    if (operation.kind === 'advancedPdfEditorReplace') return runAdvancedPdfEditorReplace(operation);
    if (operation.kind === 'advancedPdfSaveEdit') return runAdvancedPdfSaveEdit(operation);
    if (operation.kind === 'capabilityProbe') return detectCapabilities(operation.includeModuleLoad !== false);
    if (operation.kind === 'savedSearchDraftSnapshot' || operation.kind === 'savedSearchDraftApply') return runSavedSearchDraft(operation);
    if (operation.kind === 'savedSearchSummaryNativeApply') return runSavedSearchSummaryNativeApply(operation);
    if (operation.kind === 'savedSearchSummaryPublicRowApply') return runSavedSearchSummaryPublicRow(operation);
    if (operation.kind === 'suiteRunner') return runSuiteRunner(operation);
    if (operation.kind === 'fieldHelpSetValue') return runFieldHelpSetValue(operation);
    if (operation.kind === 'fieldHelpSetMandatory') return runFieldHelpSetMandatory(operation);
    if (operation.kind === 'fieldHelpSetDisabled') return runFieldHelpSetDisabled(operation);
    if (operation.kind === 'bulkRecordSubmitFields' || operation.kind === 'bulkRecordDelete') {
      return runBulkOperationWithFallback(operation);
    }
    if (
      operation.kind !== 'bodyField' &&
      operation.kind !== 'sublistField' &&
      operation.kind !== 'recordDelete' &&
      operation.kind !== 'fileCreate' &&
      operation.kind !== 'fileUpdate' &&
      operation.kind !== 'fileDelete'
    ) {
      throw new Error('Unsupported write operation.');
    }
    if (operation.kind === 'fileCreate') return runFileCreate(operation);
    if (operation.kind === 'fileUpdate') return runFileUpdate(operation);
    if (operation.kind === 'fileDelete') return runFileDelete(operation);
    if (!operation.recordType || !operation.recordId || !operation.fieldId) {
      if (operation.kind !== 'recordDelete') throw new Error('Write operation is missing required record or field identifiers.');
    }

    assertCurrentRecord(operation);

    return runRecordOperationWithFallback(operation);
  }

  try {
    assertDirectEnvelope(directEnvelope);
    return Promise.resolve(runOperation(directEnvelope.operation)).then(function (data) {
      return { ok: true, data: data };
    }).catch(function (error) {
      return {
        ok: false,
        error: error && error.message ? error.message : String(error)
      };
    });
  } catch (error) {
    return Promise.resolve({
      ok: false,
      error: error && error.message ? error.message : String(error)
    });
  }
}());
