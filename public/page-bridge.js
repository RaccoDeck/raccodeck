(function () {
  'use strict';

  function serialize(value) {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map(serialize).join(', ');
    if (typeof value === 'object') {
      try {
        return JSON.stringify(value);
      } catch (_error) {
        return String(value);
      }
    }
    return String(value);
  }

  function safeCall(operation, fallback) {
    try {
      return operation();
    } catch (_error) {
      return fallback;
    }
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
          var interval = setInterval(function() {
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

      document.body.appendChild(iframe);
      tryNextUrl();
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

  async function readCurrentRecordSnapshot(payload) {
    var modules = await loadModules(['N/currentRecord']);
    var currentRecord = modules[0];
    var fieldLimit = Number(payload && payload.fieldLimit) || 250;
    var sublistLineLimit = Math.max(0, Math.min(100, Number(payload && payload.sublistLineLimit) || 0));
    var sublistFieldLimit = Math.max(0, Math.min(40, Number(payload && payload.sublistFieldLimit) || 0));
    var record = currentRecord.get();
    if (!record) return { fields: [], sublists: [] };

    var requestedFieldIds = Array.isArray(payload && payload.fieldIds)
      ? payload.fieldIds
          .map(function (id) {
            return String(id || '').trim();
          })
          .filter(Boolean)
      : null;

    var fields = safeCall(function () {
      return record.getFields();
    }, []);

    if (requestedFieldIds && requestedFieldIds.length) {
      var available = {};
      fields.forEach(function (id) {
        available[String(id).toLowerCase()] = id;
      });
      fields = requestedFieldIds
        .map(function (id) {
          return available[String(id).toLowerCase()] || id;
        })
        .filter(function (id, index, list) {
          return list.indexOf(id) === index;
        });
    }

    fields = fields
      .slice(0, fieldLimit)
      .map(function (id) {
        return {
          id: id,
          value: serialize(safeCall(function () {
            return record.getValue({ fieldId: id });
          }, '')),
          text: serialize(safeCall(function () {
            return record.getText({ fieldId: id });
          }, '')),
        };
      });

    function readSublistFields(sublistId, warnings) {
      try {
        var fields = record.getSublistFields({ sublistId: sublistId });
        return Array.isArray(fields)
          ? fields.map(function (id) {
              return String(id || '').trim();
            }).filter(Boolean)
          : [];
      } catch (error) {
        warnings.push('Could not read fields for sublist ' + sublistId + ': ' + serialize(error && error.message ? error.message : error));
        return [];
      }
    }

    function readSublistCell(sublistId, fieldId, line, methodName, warnings) {
      try {
        return serialize(record[methodName]({ sublistId: sublistId, fieldId: fieldId, line: line }));
      } catch (error) {
        warnings.push(
          'Could not read ' + methodName + ' for ' + sublistId + '.' + fieldId + '[' + line + ']: ' +
            serialize(error && error.message ? error.message : error)
        );
        return '';
      }
    }

    var sublists = safeCall(function () {
      return record.getSublists();
    }, []).map(function (id) {
      var warnings = [];
      return {
        id: id,
        lineCount: Number(safeCall(function () {
          return record.getLineCount({ sublistId: id });
        }, 0)),
        warnings: warnings,
      };
    }).map(function (sublist) {
      var fields = sublistFieldLimit > 0 || sublistLineLimit > 0
        ? readSublistFields(sublist.id, sublist.warnings)
        : [];
      var limitedFields = sublistFieldLimit > 0 ? fields.slice(0, sublistFieldLimit) : [];
      var lineLimit = sublistLineLimit > 0 ? Math.min(sublist.lineCount, sublistLineLimit) : 0;
      var rows = [];

      for (var line = 0; line < lineLimit; line += 1) {
        var values = {};
        limitedFields.forEach(function (fieldId) {
          values[fieldId] = {
            value: readSublistCell(sublist.id, fieldId, line, 'getSublistValue', sublist.warnings),
            text: readSublistCell(sublist.id, fieldId, line, 'getSublistText', sublist.warnings),
          };
        });
        rows.push({ line: line, values: values });
      }

      return {
        id: sublist.id,
        lineCount: sublist.lineCount,
        lineLimit: sublistLineLimit,
        fieldLimit: sublistFieldLimit,
        fields: limitedFields,
        rows: rows,
        truncated:
          (sublistFieldLimit > 0 && fields.length > limitedFields.length) ||
          (sublistLineLimit > 0 && sublist.lineCount > lineLimit),
        warnings: sublist.warnings,
      };
    });

    return {
      id: serialize(record.id),
      type: serialize(record.type),
      fields: fields,
      sublists: sublists,
    };
  }

  function assertSavedSearchPage(id) {
    var url = new URL(window.location.href);
    var pathname = url.pathname.toLowerCase();
    var isExactEditor = pathname === '/app/common/search/search.nl'
      || pathname === '/next/app/common/search/search.nl';
    if (url.protocol !== 'https:' || !/(^|\.)netsuite(?:-staging)?\.com$/i.test(url.hostname)
      || !isExactEditor || url.searchParams.get('id') !== id) {
      throw new Error('Saved Search definition requires the exact saved Search editor page.');
    }
  }

  async function readSavedSearchDefinition(payload) {
    assertSavedSearchPage(payload.id);
    var modules = await loadModules(['N/search']);
    var searchModule = modules[0];
    var search;
    function loadSearch(options) {
      if (searchModule && searchModule.load && typeof searchModule.load.promise === 'function') {
        return searchModule.load.promise(options);
      }
      if (searchModule && typeof searchModule.load === 'function') {
        return searchModule.load(options);
      }
      throw new Error('NetSuite N/search.load is unavailable on this page.');
    }
    try {
      search = await loadSearch({ id: payload.id });
    } catch (firstError) {
      if (!payload.searchType) throw firstError;
      search = await loadSearch({ id: payload.id, type: payload.searchType });
    }
    var allowedColumnKeys = ['name', 'join', 'formula', 'function', 'label', 'summary', 'sort', 'whenOrderedBy', 'whenOrderedByJoin', 'whenOrderedByAlias'];
    function rejectEnumerableSymbols(value) {
      if (Object.getOwnPropertySymbols(value).some(function (key) {
        return Object.prototype.propertyIsEnumerable.call(value, key);
      })) throw new Error('Saved Search declared data contains an unrepresentable symbol key.');
    }
    function requireBoundedArray(value, limit, label) {
      if (!Array.isArray(value) || value.length > limit) {
        throw new Error('Saved Search ' + label + ' is unavailable or exceeded the allowed item boundary.');
      }
      rejectEnumerableSymbols(value);
      if (Object.keys(value).some(function (key) {
        return !/^(?:0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length;
      })) throw new Error('Saved Search ' + label + ' contains unrepresentable array properties.');
      for (var index = 0; index < value.length; index++) {
        if (!Object.prototype.hasOwnProperty.call(value, index)) {
          throw new Error('Saved Search ' + label + ' contains unavailable sparse items.');
        }
      }
      return value;
    }
    function mapBoundedArray(value, limit, label, project) {
      requireBoundedArray(value, limit, label);
      var length = value.length;
      var output = [];
      for (var index = 0; index < length; index++) {
        // A preceding native getter must not turn the remaining input into holes
        // that Array.map would silently skip.
        if (!Object.prototype.hasOwnProperty.call(value, index)) throw new Error('Saved Search ' + label + ' contains unavailable sparse items.');
        output.push(project(value[index]));
      }
      if (value.length !== length) throw new Error('Saved Search ' + label + ' changed during the declared read.');
      requireBoundedArray(value, limit, label);
      return output;
    }
    if (!search || typeof search !== 'object') throw new Error('Saved Search definition is unavailable.');
    var nativeSearchType = search.searchType;
    if (!isSuiteletIdentifier(nativeSearchType)) throw new Error('Saved Search native search type is unavailable or invalid.');
    // This is the existing ten-property column projection, not the full native
    // definition. Optional null/undefined properties remain absent in that schema.
    var columns = mapBoundedArray(search.columns, 500, 'columns', function (column) {
      if (typeof column === 'string') {
        if (!column.trim() || column.length > 20000) throw new Error('Saved Search column name is unavailable or exceeded the allowed text boundary.');
        return { name: column };
      }
      if (!column || typeof column !== 'object' || Array.isArray(column)) throw new Error('Saved Search column is unavailable or invalid.');
      var serializer = column.toJSON;
      var raw = {};
      if (serializer !== undefined) {
        if (typeof serializer !== 'function') throw new Error('Saved Search column serializer is unavailable or invalid.');
        raw = serializer.call(column);
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Saved Search column serializer returned an unavailable projection.');
      }
      var output = {};
      allowedColumnKeys.forEach(function (key) {
        var serializedValue = raw[key];
        var value = serializedValue !== undefined ? serializedValue : column[key];
        if (value === undefined || value === null) return;
        if (typeof value !== 'string' || value.length > 20000) {
          throw new Error('Saved Search column property is unrepresentable or exceeded the allowed text boundary.');
        }
        output[key] = value;
      });
      if (typeof output.name !== 'string' || !output.name.trim()) throw new Error('Saved Search required column name is unavailable or invalid.');
      return output;
    });
    var settings = mapBoundedArray(search.settings, 100, 'settings', function (setting) {
      // Native string settings do not supply a demonstrable name/value mapping.
      if (!setting || typeof setting !== 'object' || Array.isArray(setting)) throw new Error('Saved Search setting name/value projection is unavailable.');
      var name = setting.name;
      var value = setting.value;
      if (!isSuiteletIdentifier(name) || typeof value !== 'string' || value.length > 20000) {
        throw new Error('Saved Search setting is unrepresentable or exceeded the allowed text boundary.');
      }
      return { name: name, value: value };
    });
    function toBoundedJsonValue(value, depth) {
      if (depth > 8) throw new Error('Saved Search filter expression exceeded the allowed nesting boundary.');
      if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw new Error('Saved Search filter expression contains an unrepresentable number.');
        return value;
      }
      if (Array.isArray(value)) {
        return mapBoundedArray(value, 2000, 'filter expression', function (item) {
          return toBoundedJsonValue(item, depth + 1);
        });
      }
      if (value && typeof value === 'object') {
        rejectEnumerableSymbols(value);
        var keys = Object.keys(value);
        if (keys.length > 1000) throw new Error('Saved Search filter expression exceeded the allowed object key boundary.');
        var output = {};
        keys.forEach(function (key) {
          if (!/^[A-Za-z][A-Za-z0-9_]{0,511}$/.test(key)) throw new Error('Saved Search filter expression contains an unrepresentable object key.');
          output[key] = toBoundedJsonValue(value[key], depth + 1);
        });
        return output;
      }
      throw new Error('Saved Search filter expression contains an unrepresentable value.');
    }
    var expression = toBoundedJsonValue(requireBoundedArray(search.filterExpression, 2000, 'filter expression'), 0);
    if (JSON.stringify(expression).length > 500000) throw new Error('Saved Search filter expression exceeded the allowed boundary.');
    var data = { columns: columns, filterExpression: expression, id: payload.id, searchType: nativeSearchType, settings: settings };
    // Match the unchanged typed validator's UTF-8 result-byte boundary.
    if (new TextEncoder().encode(JSON.stringify(data)).byteLength > 5500000) throw new Error('Saved Search definition exceeded the allowed result boundary.');
    assertSavedSearchPage(payload.id);
    return data;
  }

  var RECORD_OBJECT_BODY_PROPERTIES_TO_EXCLUDE = [
    'wfPI',
    'wfSR',
    'wfVF',
    'wfFC',
    'wfPS',
    'nsbrowserenv',
    '_multibtnstate_',
    'entryformquerystring',
    'wfinstances',
    'whence',
    '_eml_nkey_',
    '_csrf',
    'ntype',
    'nluser',
    'nlrole',
    'nldept',
    'nlloc',
    'nlsub',
    'baserecordtype',
  ];
  var RECORD_OBJECT_XML_RESPONSE_LIMIT = 5000000;
  var RECORD_OBJECT_XML_TIMEOUT_MS = 10000;

  function normalizeRecordObjectValue(value) {
    var text = serialize(value);
    return text === 'null' ? '' : text;
  }

  function parseRecordObjectList(value) {
    return String(value || '')
      .split(',')
      .map(function (item) {
        return item.trim();
      })
      .filter(Boolean);
  }

  function pushUniqueRecordObjectValue(list, value) {
    var text = String(value || '').trim();
    if (!text) return;
    if (list.indexOf(text) < 0) list.push(text);
  }

  function pushRecordObjectWarning(warnings, message) {
    if (warnings.length < 12) {
      warnings.push(message);
    } else if (warnings.length === 12) {
      warnings.push('Additional warnings truncated.');
    }
  }

  function shouldExcludeRecordObjectBodyField(fieldId) {
    return (
      RECORD_OBJECT_BODY_PROPERTIES_TO_EXCLUDE.indexOf(fieldId) >= 0 ||
      fieldId.indexOf('nsapi') === 0 ||
      fieldId.indexOf('nlapi') === 0 ||
      /(?:password|passwd|pwd|secret|token|credential|authorization|auth_?code|csrf|signature|private_?key|certificate|cookie|session)/i.test(fieldId)
    );
  }

  function resolveRecordObjectPageUrl(urlLike) {
    var url = new URL(urlLike);
    var nextMatch = /^\/next\/[a-z0-9_-]+\/([1-9]\d*)\/?$/i.exec(url.pathname);
    if (!nextMatch) return url;

    var currentUrl = new URL(window.location.href);
    var frame = document.getElementById('classicIframe');
    var frameSource = frame && String(frame.tagName).toUpperCase() === 'IFRAME'
      ? frame.getAttribute('src') || frame.src || ''
      : '';
    if (
      currentUrl.origin !== url.origin ||
      currentUrl.pathname !== url.pathname ||
      !frameSource
    ) {
      throw new Error('Record XML requires the unchanged NetSuite Next record target.');
    }

    var frameUrl = new URL(frameSource, url.origin);
    if (
      frameUrl.origin !== url.origin ||
      !/^\/app\//i.test(frameUrl.pathname) ||
      !/\.nl$/i.test(frameUrl.pathname) ||
      frameUrl.searchParams.get('id') !== nextMatch[1]
    ) {
      throw new Error('Record XML requires a correlated NetSuite Next Classic iframe.');
    }
    return frameUrl;
  }

  function evaluateRecordObjectPage(urlLike) {
    var url = resolveRecordObjectPageUrl(urlLike);
    var recordId = url.searchParams.get('id') || '';
    if (
      url.protocol !== 'https:' ||
      !/(^|\.)netsuite(?:-staging)?\.com$/i.test(url.hostname) ||
      url.username ||
      url.password ||
      url.port ||
      !/^\/app\//i.test(url.pathname) ||
      !/\.nl$/i.test(url.pathname) ||
      /^\/app\/center\//i.test(url.pathname) ||
      /(?:^|\/)(?:search|searchresults|savedsearchresults|reportrunner|report|workflow(?:manager|list|desktop|wizard)?|scriptnotearchive|savedsearchlist)\.nl$/i.test(url.pathname) ||
      !/^[1-9]\d*$/.test(recordId) ||
      /^(?:t|true|1)$/i.test(url.searchParams.get('e') || '')
    ) {
      throw new Error('Record XML requires an authenticated NetSuite record view page with a positive numeric internal ID.');
    }
    return { recordId: recordId, url: url };
  }

  function buildRecordObjectXmlUrl(editMode, pageUrl) {
    var page = evaluateRecordObjectPage(pageUrl || window.location.href);
    var url = new URL(page.url.origin + page.url.pathname);
    ['id', 'rectype', 'recordtype'].forEach(function (name) {
      var value = page.url.searchParams.get(name);
      if (value && /^[a-z0-9_-]+$/i.test(value)) url.searchParams.set(name, value);
    });
    url.searchParams.set('xml', 'T');
    if (editMode) url.searchParams.set('e', 'T');
    return url.href;
  }

  function recordObjectTargetMatches(expectedUrl, currentUrl) {
    try {
      var expected = evaluateRecordObjectPage(expectedUrl);
      var current = evaluateRecordObjectPage(currentUrl);
      return expected.url.origin === current.url.origin &&
        expected.url.pathname === current.url.pathname &&
        expected.recordId === current.recordId;
    } catch (_error) {
      return false;
    }
  }

  async function fetchRecordObjectXml(editMode, pageUrl) {
    var page = evaluateRecordObjectPage(pageUrl || window.location.href);
    var url = buildRecordObjectXmlUrl(editMode, page.url.href);
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, RECORD_OBJECT_XML_TIMEOUT_MS);
    try {
      var response = await fetch(url, {
        credentials: 'same-origin',
        method: 'GET',
        headers: { Accept: 'application/xml,text/xml,text/plain' },
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Record XML request failed with HTTP ' + response.status);
      if (response.url) {
        var received = new URL(response.url);
        if (
          received.origin !== page.url.origin ||
          received.pathname !== page.url.pathname ||
          (received.searchParams.get('id') && received.searchParams.get('id') !== page.recordId)
        ) throw new Error('Record XML response crossed the requested record boundary.');
      }
      var contentType = response.headers && response.headers.get
        ? response.headers.get('content-type') || ''
        : '';
      if (contentType && !/(?:xml|text\/plain)/i.test(contentType)) {
        throw new Error('Record XML response used an unsupported content type.');
      }
      var contentLength = response.headers && response.headers.get
        ? Number(response.headers.get('content-length'))
        : NaN;
      if (Number.isFinite(contentLength) && contentLength > RECORD_OBJECT_XML_RESPONSE_LIMIT) {
        throw new Error('Record XML exceeds the 5000000-byte limit.');
      }
      var text = await response.text();
      var byteLength = typeof TextEncoder === 'function'
        ? new TextEncoder().encode(text).byteLength
        : text.length;
      if (byteLength > RECORD_OBJECT_XML_RESPONSE_LIMIT) {
        throw new Error('Record XML exceeds the 5000000-byte limit.');
      }
      if (!recordObjectTargetMatches(page.url.href, window.location.href)) {
        throw new Error('Record XML target changed before the response completed.');
      }
      return { recordId: page.recordId, text: text, url: url };
    } catch (error) {
      if (controller.signal.aborted) throw new Error('Record XML request timed out.');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  function findRecordObjectRoot(xml) {
    return xml.querySelector('nsResponse') || xml.querySelector('nlapiResponse') || xml;
  }

  function findRecordObjectRecord(xml) {
    var root = findRecordObjectRoot(xml);
    return root ? root.querySelector('record') : null;
  }

  function setRecordObjectField(snapshot, fieldId, value, text, fieldLimit) {
    if (!fieldId || shouldExcludeRecordObjectBodyField(fieldId)) return;
    var existing = snapshot.fields.find(function (field) {
      return field.id.toLowerCase() === fieldId.toLowerCase();
    });
    if (existing) {
      if (!existing.value && value) existing.value = value;
      if (!existing.text && text) existing.text = text;
      return;
    }
    if (snapshot.fields.length >= fieldLimit) return;
    snapshot.fields.push({ id: fieldId, value: value || '', text: text || '' });
  }

  function parseRecordObjectXml(xmlString, metadata, payload) {
    var fieldLimit = Math.max(0, Math.min(500, Number(payload && payload.fieldLimit) || 250));
    var sublistLineLimit = Math.max(0, Math.min(100, Number(payload && payload.sublistLineLimit) || 100));
    var sublistFieldLimit = Math.max(0, Math.min(40, Number(payload && payload.sublistFieldLimit) || 40));
    var warnings = [];
    var xml = new DOMParser().parseFromString(xmlString, 'application/xml');
    var parseError = xml.querySelector('parsererror');
    if (parseError) throw new Error('NetSuite record XML could not be parsed.');

    var record = findRecordObjectRecord(xml);
    if (!record) throw new Error('NetSuite record XML did not include a record node.');

    var snapshot = {
      id: normalizeRecordObjectValue(record.getAttribute('id') || safeCall(function () { return nlapiGetRecordId(); }, '')),
      type: normalizeRecordObjectValue(record.getAttribute('recordType') || safeCall(function () { return nlapiGetRecordType(); }, '')),
      fields: [],
      metadata: metadata,
      sublists: [],
      warnings: warnings,
    };

    parseRecordObjectList(record.getAttribute('fields')).forEach(function (fieldId) {
      setRecordObjectField(snapshot, fieldId, '', '', fieldLimit);
    });

    Array.prototype.slice.call(record.children || []).forEach(function (child) {
      var tagName = child.tagName;
      if (tagName !== 'machine') {
        setRecordObjectField(snapshot, tagName, normalizeRecordObjectValue(child.textContent), '', fieldLimit);
        return;
      }

      var sublistId = normalizeRecordObjectValue(child.getAttribute('name'));
      if (!sublistId) return;

      var allFields = parseRecordObjectList(child.getAttribute('fields'));
      var rawLines = Array.prototype.slice.call(child.children || []);
      rawLines.forEach(function (line) {
        Array.prototype.slice.call(line.children || []).forEach(function (column) {
          pushUniqueRecordObjectValue(allFields, column.tagName);
        });
      });

      var limitedFields = allFields.filter(function (fieldId) {
        return !shouldExcludeRecordObjectBodyField(fieldId);
      }).slice(0, sublistFieldLimit);
      var lineLimit = Math.min(rawLines.length, sublistLineLimit);
      var rows = [];
      for (var lineIndex = 0; lineIndex < lineLimit; lineIndex += 1) {
        var line = rawLines[lineIndex];
        var rawValues = {};
        Array.prototype.slice.call(line.children || []).forEach(function (column) {
          rawValues[column.tagName] = normalizeRecordObjectValue(column.textContent);
        });
        var values = {};
        limitedFields.forEach(function (fieldId) {
          values[fieldId] = { value: rawValues[fieldId] || '', text: '' };
        });
        rows.push({ line: lineIndex, values: values });
      }

      snapshot.sublists.push({
        id: sublistId,
        lineCount: rawLines.length,
        lineLimit: sublistLineLimit,
        fieldLimit: sublistFieldLimit,
        fields: limitedFields,
        rows: rows,
        source: 'xml',
        truncated: allFields.length > limitedFields.length || rawLines.length > lineLimit,
        warnings: [],
      });
    });

    return snapshot;
  }

  function enrichRecordObjectSnapshotWithSuiteScript1(snapshot, payload) {
    if (!snapshot || !snapshot.type || !snapshot.id) return;
    if (typeof nlapiLoadRecord !== 'function' || typeof nsapiInitRecords !== 'function') {
      snapshot.warnings.push('SuiteScript 1.0 enrichment skipped: legacy record APIs are not available on this page.');
      return;
    }

    try {
      if (!window.nsRecordTypes) nsapiInitRecords();
    } catch (error) {
      snapshot.warnings.push('SuiteScript 1.0 enrichment skipped: nsapiInitRecords failed: ' + serialize(error && error.message ? error.message : error));
      return;
    }

    if (!window.nsRecordTypes) {
      snapshot.warnings.push('SuiteScript 1.0 enrichment skipped: nsRecordTypes is not available.');
      return;
    }

    var record;
    var suppressedStrictModeNoise = false;
    var originalConsoleError = typeof console !== 'undefined' && console && typeof console.error === 'function'
      ? console.error
      : null;
    try {
      if (originalConsoleError) {
        console.error = function () {
          var message = Array.prototype.map.call(arguments, function (value) {
            return value && value.stack ? value.stack : String(value);
          }).join(' ');
          if (
            /caller.*callee.*arguments/i.test(message) &&
            /(nsapiQueryScript|nlapiLoadRecord|NLAPI\.jsp)/i.test(message)
          ) {
            suppressedStrictModeNoise = true;
            return;
          }
          return originalConsoleError.apply(console, arguments);
        };
      }
      record = nlapiLoadRecord(snapshot.type, snapshot.id);
    } catch (error) {
      snapshot.warnings.push('SuiteScript 1.0 enrichment failed: ' + serialize(error && error.message ? error.message : error));
      return;
    } finally {
      if (originalConsoleError) console.error = originalConsoleError;
    }
    if (!record) return;
    if (suppressedStrictModeNoise) {
      snapshot.warnings.push('SuiteScript 1.0 enrichment suppressed known NetSuite strict-mode usage console noise.');
    }

    snapshot.metadata.suiteScript1Enriched = true;

    var fieldLimit = Math.max(0, Math.min(500, Number(payload && payload.fieldLimit) || 250));
    var allFields = safeCall(function () {
      return record.getAllFields();
    }, []);
    if (Array.isArray(allFields)) {
      allFields.forEach(function (fieldId) {
        if (!fieldId || shouldExcludeRecordObjectBodyField(fieldId)) return;
        setRecordObjectField(
          snapshot,
          fieldId,
          normalizeRecordObjectValue(safeCall(function () { return record.getFieldValue(fieldId); }, '')),
          '',
          fieldLimit,
        );
      });
    }

    snapshot.sublists.forEach(function (sublist) {
      var allSublistFields = sublist.fields.slice();
      var lineCount = sublist.lineCount;

      try {
        var loadedLineCount = Number(record.getLineItemCount(sublist.id));
        if (!Number.isNaN(loadedLineCount)) lineCount = Math.max(lineCount, loadedLineCount);
      } catch (error) {
        pushRecordObjectWarning(sublist.warnings, 'Could not read line count for sublist ' + sublist.id + ': ' + serialize(error && error.message ? error.message : error));
      }

      try {
        var loadedFields = record.getAllLineItemFields(sublist.id);
        if (Array.isArray(loadedFields)) {
          loadedFields.forEach(function (fieldId) {
            if (!shouldExcludeRecordObjectBodyField(fieldId)) {
              pushUniqueRecordObjectValue(allSublistFields, fieldId);
            }
          });
        }
      } catch (error) {
        pushRecordObjectWarning(sublist.warnings, 'Could not read columns for sublist ' + sublist.id + ': ' + serialize(error && error.message ? error.message : error));
      }

      sublist.lineCount = lineCount;
      sublist.fields = allSublistFields.slice(0, sublist.fieldLimit || 40);
      sublist.truncated = sublist.truncated || allSublistFields.length > sublist.fields.length || lineCount > (sublist.lineLimit || 0);
      sublist.source = sublist.source === 'xml' ? 'xml+suiteScript1' : sublist.source;

      var rowsByLine = {};
      sublist.rows.forEach(function (row) {
        rowsByLine[row.line] = row;
      });

      var readLineLimit = Math.min(lineCount, sublist.lineLimit || 0);
      for (var lineIndex = 0; lineIndex < readLineLimit; lineIndex += 1) {
        var row = rowsByLine[lineIndex];
        if (!row) {
          row = { line: lineIndex, values: {} };
          sublist.rows.push(row);
        }

        sublist.fields.forEach(function (fieldId) {
          var existing = row.values[fieldId];
          if (existing && existing.value) return;
          try {
            row.values[fieldId] = {
              value: normalizeRecordObjectValue(record.getLineItemValue(sublist.id, fieldId, lineIndex + 1)),
              text: existing && existing.text ? existing.text : '',
            };
          } catch (error) {
            if (!existing) row.values[fieldId] = { value: '', text: '' };
            pushRecordObjectWarning(
              sublist.warnings,
              'Could not read ' + sublist.id + '.' + fieldId + '[' + lineIndex + ']: ' + serialize(error && error.message ? error.message : error),
            );
          }
        });
      }

      sublist.rows.sort(function (a, b) {
        return a.line - b.line;
      });
    });
  }

  function stripSuiteQlCommentsAndLiterals(query) {
    return String(query || '')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/--[^\r\n]*/g, ' ')
      .replace(/'(?:''|[^'])*'/g, "''")
      .replace(/"(?:\"\"|[^"])*"/g, '""');
  }

  function shouldRetryRecordObjectXml(error) {
    var message = error && error.message ? String(error.message) : String(error);
    return /Record XML request failed with HTTP|record XML could not be parsed|record XML did not include (?:a record node|sublist machine nodes)/i.test(message);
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

  async function readRecordObjectSnapshot(payload) {
    var pageUrl = window.location.href;
    var page = evaluateRecordObjectPage(pageUrl);
    var metadata = {
      source: 'xml',
      suiteScript1Enriched: false,
      url: '',
      usedEditMode: false,
    };
    var first;
    try {
      first = await fetchRecordObjectXml(false, pageUrl);
      metadata.url = first.url;
      var snapshot = parseRecordObjectXml(first.text, metadata, payload);
      if (snapshot.id !== page.recordId) throw new Error('Record XML did not match the current record target.');
      if (!snapshot.sublists.length) throw new Error('Record XML did not include sublist machine nodes.');
      enrichRecordObjectSnapshotWithSuiteScript1(snapshot, payload);
      return snapshot;
    } catch (firstError) {
      if (!shouldRetryRecordObjectXml(firstError)) throw firstError;
      metadata.usedEditMode = true;
      try {
        var retry = await fetchRecordObjectXml(true, pageUrl);
        metadata.url = retry.url;
        var retrySnapshot = parseRecordObjectXml(retry.text, metadata, payload);
        if (retrySnapshot.id !== page.recordId) throw new Error('Record XML did not match the current record target.');
        retrySnapshot.warnings.push('Retried record XML with e=T&xml=T after initial read failed: ' + serialize(firstError && firstError.message ? firstError.message : firstError));
        enrichRecordObjectSnapshotWithSuiteScript1(retrySnapshot, payload);
        return retrySnapshot;
      } catch (retryError) {
        throw new Error('Unable to load NetSuite record XML: ' + serialize(retryError && retryError.message ? retryError.message : retryError));
      }
    }
  }

  var TRANSACTION_FILE_TO_RECORD_TYPE = {
    cashsale: 'cashsale',
    custinvc: 'invoice',
    custcred: 'creditmemo',
    customercredit: 'creditmemo',
    customerpayment: 'customerpayment',
    custpymt: 'customerpayment',
    estimate: 'estimate',
    invoice: 'invoice',
    itemfulfillment: 'itemfulfillment',
    itemship: 'itemfulfillment',
    itemrcpt: 'itemreceipt',
    opprtnty: 'opportunity',
    opportunity: 'opportunity',
    returnauthorization: 'returnauthorization',
    rtnauth: 'returnauthorization',
    salesord: 'salesorder',
    salesorder: 'salesorder',
  };

  var TRANSACTION_RECORD_TYPE_TO_FILE = {
    cashsale: 'cashsale',
    creditmemo: 'custcred',
    customercredit: 'custcred',
    customerpayment: 'custpymt',
    estimate: 'estimate',
    invoice: 'custinvc',
    itemfulfillment: 'itemship',
    itemreceipt: 'itemrcpt',
    opportunity: 'opprtnty',
    returnauthorization: 'rtnauth',
    salesorder: 'salesord',
  };
  var TRANSACTION_JOURNEY_RECORD_LIMIT = 200;
  var TRANSACTION_JOURNEY_WARNING_LIMIT = 20;

  function normalizeTransactionRecordType(value) {
    var normalized = String(value || '')
      .toLowerCase()
      .replace(/\.nl$/i, '')
      .replace(/[^a-z0-9]/g, '');
    if (!normalized) return '';
    if (TRANSACTION_FILE_TO_RECORD_TYPE[normalized]) return TRANSACTION_FILE_TO_RECORD_TYPE[normalized];
    if (normalized.indexOf('salesord') >= 0) return 'salesorder';
    if (normalized.indexOf('custinvc') >= 0 || normalized.indexOf('invoice') >= 0) return 'invoice';
    if (normalized.indexOf('custpymt') >= 0 || normalized.indexOf('payment') >= 0) return 'customerpayment';
    if (normalized.indexOf('itemship') >= 0 || normalized.indexOf('fulfillment') >= 0) return 'itemfulfillment';
    if (normalized.indexOf('estimate') >= 0 || normalized.indexOf('quote') >= 0) return 'estimate';
    if (normalized.indexOf('opportunity') >= 0) return 'opportunity';
    if (normalized.indexOf('cashsale') >= 0) return 'cashsale';
    if (normalized.indexOf('credit') >= 0 || normalized.indexOf('custcred') >= 0) return 'creditmemo';
    return normalized;
  }

  function inferTransactionRecordFromUrl(urlText) {
    try {
      var url = new URL(String(urlText || location.href), location.href);
      var file = url.pathname.split('/').pop() || '';
      return {
        recordId: url.searchParams.get('id') || '',
        recordType: normalizeTransactionRecordType(file),
        url: url.toString(),
      };
    } catch (_error) {
      return { recordId: '', recordType: '', url: String(urlText || location.href) };
    }
  }

  function parseTransactionJourneyTarget(urlText) {
    try {
      var url = new URL(String(urlText || ''));
      var file = (url.pathname.split('/').pop() || '').replace(/\.nl$/i, '').toLowerCase();
      var recordType = TRANSACTION_FILE_TO_RECORD_TYPE[file] || '';
      var recordId = url.searchParams.get('id') || '';
      if (
        url.protocol !== 'https:'
        || !/(^|\.)netsuite(?:-staging)?\.com$/i.test(url.hostname)
        || url.username
        || url.password
        || url.port
        || !/^\/app\/accounting\/transactions\/[a-z0-9_-]+\.nl$/i.test(url.pathname)
        || !recordType
        || !/^[1-9]\d{0,19}$/.test(recordId)
        || /^(?:t|true|1)$/i.test(url.searchParams.get('e') || '')
      ) return null;
      return { recordId: recordId, recordType: recordType, url: url };
    } catch (_error) {
      return null;
    }
  }

  function assertTransactionJourneyTarget(payload, owner) {
    var expected = parseTransactionJourneyTarget(payload && payload.url);
    var actual = parseTransactionJourneyTarget((owner || window).location.href);
    if (
      !expected
      || !actual
      || payload.recordId !== expected.recordId
      || normalizeTransactionRecordType(payload.recordType) !== expected.recordType
      || Array.from(expected.url.searchParams.keys()).some(function (key) { return key !== 'id'; })
      || expected.url.hash
      || expected.url.origin !== actual.url.origin
      || expected.url.pathname !== actual.url.pathname
      || expected.recordId !== actual.recordId
      || expected.recordType !== actual.recordType
    ) throw new Error('Transaction relationship read target did not match the correlated transaction view.');
    return expected;
  }

  function boundedJourneyText(value, maximum) {
    return serialize(value).trim().replace(/\s+/g, ' ').slice(0, maximum);
  }

  function getSelectObject(value) {
    if (Array.isArray(value)) return value[0] || {};
    if (value && typeof value === 'object') return value;
    return {};
  }

  function makeTransactionUrl(recordType, recordId) {
    var file = TRANSACTION_RECORD_TYPE_TO_FILE[recordType] || recordType;
    if (!file || !recordId) return '';
    return location.origin + '/app/accounting/transactions/' + encodeURIComponent(file) + '.nl?id=' + encodeURIComponent(recordId);
  }

  function normalizeSearchRecord(raw, relationship) {
    var recordType = normalizeTransactionRecordType(raw.recordType || raw.typeText || raw.typeValue || raw.text);
    var recordId = boundedJourneyText(raw.recordId || raw.id, 20);
    var tranId = boundedJourneyText(raw.tranId, 256);
    return {
      amount: boundedJourneyText(raw.amount, 256),
      date: boundedJourneyText(raw.date, 256),
      recordId: recordId,
      recordType: recordType,
      relationship: relationship,
      source: raw.source,
      statusText: boundedJourneyText(raw.statusText, 2000),
      text: boundedJourneyText(raw.text || raw.typeText || recordType, 160) + (tranId ? ' ' + tranId : recordId ? ' #' + recordId : ''),
      tranId: tranId,
      url: makeTransactionUrl(recordType, recordId),
    };
  }

  function pushJourneyWarning(warnings, message) {
    if (warnings.indexOf(message) < 0 && warnings.length < TRANSACTION_JOURNEY_WARNING_LIMIT) warnings.push(message);
  }

  function pushSearchResults(searchModule, filters, relationship, records, warnings, parentSalesOrderId) {
    try {
      var exactId = filters.find(function (filter) { return Array.isArray(filter) && filter[0] === 'internalid' && filter[1] === 'anyof'; });
      var typeColumn = searchModule.createColumn({ name: 'type' });
      var tranIdColumn = searchModule.createColumn({ name: 'tranid' });
      var internalIdColumn = searchModule.createColumn({ name: 'internalid', sort: searchModule.Sort && searchModule.Sort.ASC });
      var statusColumn = searchModule.createColumn({ name: 'status' });
      var dateColumn = searchModule.createColumn({ name: 'trandate' });
      var amountColumn = searchModule.createColumn({ name: 'amount' });
      var results = searchModule
        .create({
          type: searchModule.Type && searchModule.Type.TRANSACTION ? searchModule.Type.TRANSACTION : 'transaction',
          filters: filters,
          columns: [typeColumn, tranIdColumn, internalIdColumn, statusColumn, dateColumn, amountColumn],
        })
        .run()
        .getRange({ start: 0, end: 51 }) || [];
      if (results.length > 50) pushJourneyWarning(warnings, relationship + ' search reached the 50-result limit.');

      for (var index = 0; index < Math.min(results.length, 50); index += 1) {
        var result = results[index];
        var record = normalizeSearchRecord({
          amount: readSearchValue(result, amountColumn),
          date: readSearchValue(result, dateColumn),
          recordId: readSearchValue(result, internalIdColumn) || serialize(result.id),
          statusText: readSearchText(result, statusColumn) || readSearchValue(result, statusColumn),
          tranId: readSearchValue(result, tranIdColumn),
          recordType: readSearchValue(result, typeColumn) || readSearchText(result, typeColumn),
          typeText: readSearchText(result, typeColumn),
          source: 'N/search',
        }, relationship);
        if (exactId && record.recordId !== exactId[2]) continue;
        if (relationship === 'payment-applied-invoice' && record.recordType !== 'invoice') continue;
        if (parentSalesOrderId && record.recordType === 'itemfulfillment') record.parentSalesOrderId = parentSalesOrderId;
        pushUniqueJourneyRecord(records, record, warnings);
      }
    } catch (error) {
      pushJourneyWarning(warnings, (relationship || 'transaction') + ' search unavailable: ' + (error && error.message ? error.message : String(error)));
    }
  }

  function pushUniqueJourneyRecord(records, record, warnings) {
    if (!record || !/^[1-9]\d{0,19}$/.test(record.recordId || '') || !TRANSACTION_RECORD_TYPE_TO_FILE[record.recordType]) return;
    if (records.some(function (existing) {
      return existing.relationship === record.relationship && existing.recordId === record.recordId
        && existing.recordType === record.recordType && existing.parentSalesOrderId === record.parentSalesOrderId
        && existing.viaRecordType === record.viaRecordType && existing.viaRecordId === record.viaRecordId;
    })) return;
    if (records.length >= TRANSACTION_JOURNEY_RECORD_LIMIT) {
      pushJourneyWarning(warnings, 'Transaction relationships reached the ' + TRANSACTION_JOURNEY_RECORD_LIMIT + '-record limit.');
      return;
    }
    records.push(record);
  }

  function runSuiteQlRows(queryModule, sql, params, warnings, label) {
    try {
      return queryModule.runSuiteQL({ query: sql, params: params }).asMappedResults();
    } catch (error) {
      pushJourneyWarning(warnings, label + ' SuiteQL unavailable: ' + (error && error.message ? error.message : String(error)));
      return [];
    }
  }

  // Reduce repeated item lines to document edges before applying the read limit.
  function readJourneyEdges(queryModule, select, params, limit, warnings, label) {
    var rows = runSuiteQlRows(queryModule, 'SELECT * FROM (' + select + ') WHERE ROWNUM <= ' + (limit + 1), params, warnings, label);
    if (rows.length > limit) pushJourneyWarning(warnings, label + ' reached the ' + limit + '-relationship limit.');
    return rows.slice(0, limit);
  }

  function searchRecordFromSuiteQlRow(row, relationship) {
    return normalizeSearchRecord({
      recordId: row.id, recordType: row.type, statusText: row.status, tranId: row.tranid, source: 'N/query',
    }, relationship);
  }

  function readOrderFulfillments(queryModule, orders, records, warnings, guard) {
    if (!orders.length) return;
    var params = orders.map(function (order) { return order.recordId; });
    var placeholders = params.map(function () { return '?'; }).join(', ');
    var selects = [
      'SELECT DISTINCT t.id, t.type, t.tranid, t.status, tl.createdfrom AS parentid FROM transactionline tl JOIN transaction t ON t.id = tl.transaction WHERE t.type = \'ItemShip\' AND tl.createdfrom IN (' + placeholders + ') ORDER BY t.id, tl.createdfrom',
      'SELECT DISTINCT t.id, t.type, t.tranid, t.status, ntll.previousdoc AS parentid FROM NextTransactionLineLink ntll JOIN transaction t ON t.id = ntll.nextdoc WHERE t.type = \'ItemShip\' AND ntll.linktype = \'ShipRcpt\' AND ntll.previousdoc IN (' + placeholders + ') ORDER BY t.id, ntll.previousdoc',
    ];
    if (guard) selects.push(selects[1].replace('NextTransactionLineLink', 'PreviousTransactionLineLink'));
    selects.forEach(function (select, index) {
      var label = index === 0 ? 'Sales Order fulfillment Created From' : 'Sales Order fulfillment line links';
      if (guard) guard();
      var rows = readJourneyEdges(queryModule, select, params, 100, warnings, label);
      if (guard) guard();
      rows.forEach(function (row) {
        var record = searchRecordFromSuiteQlRow(row, 'created-from-source');
        var parentId = serialize(row.parentid);
        if (record.recordType !== 'itemfulfillment' || params.indexOf(parentId) < 0) return;
        record.parentSalesOrderId = parentId;
        pushUniqueJourneyRecord(records, record, warnings);
      });
    });
  }

  // Expand only directed, typed edges from the payment being viewed. Bind a small
  // frontier for each stage rather than querying once per application or item line.
  function readPaymentJourney(query, search, paymentId, records, warnings, guard) {
    function ids(type) {
      var result = [];
      records.forEach(function (r) {
        if (r.recordType === type && (r.relationship === 'payment-chain-source' || r.relationship === 'payment-applied-invoice') && result.indexOf(r.recordId) < 0) result.push(r.recordId);
      });
      if (result.length > 20) pushJourneyWarning(warnings, 'Payment Journey reached the 20-' + type + ' expansion limit.');
      return result.slice(0, 20);
    }
    function parents(viaIds, viaType, type, linkType, createdFrom) {
      if (!query || !viaIds.length || records.length >= TRANSACTION_JOURNEY_RECORD_LIMIT) return;
      var marks = viaIds.map(function () { return '?'; }).join(', ');
      var relation = viaType === 'CustPymt' ? 'payment-applied-invoice' : 'payment-chain-source';
      var label = 'Payment Journey ' + viaType + ' to ' + type;
      function collect(table, child, parent, link) {
        var sql = 'SELECT DISTINCT t.id, t.type, t.tranid, t.status, ' + child + ' AS viaid FROM ' + table + ' l JOIN transaction t ON t.id = ' + parent + ' JOIN transaction v ON v.id = ' + child
          + ' WHERE v.id IN (' + marks + ') AND v.type = ? AND t.type = ?' + (link ? ' AND l.linktype = ?' : '') + ' ORDER BY t.id, ' + child;
        var args = viaIds.concat(viaType, type);
        if (link) args.push(link);
        guard();
        var rows = readJourneyEdges(query, sql, args, relation === 'payment-applied-invoice' ? 20 : 40, warnings, label);
        guard();
        rows.forEach(function (row) {
          var viaId = serialize(row.viaid);
          if (viaIds.indexOf(viaId) < 0 || row.type !== type) return;
          var record = searchRecordFromSuiteQlRow(row, relation);
          if (relation === 'payment-chain-source') {
            record.viaRecordId = viaId;
            record.viaRecordType = normalizeTransactionRecordType(viaType);
          }
          pushUniqueJourneyRecord(records, record, warnings);
        });
      }
      if (createdFrom) collect('transactionline', 'l.transaction', 'l.createdfrom');
      if (linkType) {
        collect('NextTransactionLineLink', 'l.nextdoc', 'l.previousdoc', linkType);
        collect('PreviousTransactionLineLink', 'l.nextdoc', 'l.previousdoc', linkType);
      }
    }
    parents([paymentId], 'CustPymt', 'CustInvc', 'Payment', false);
    if (!ids('invoice').length && search) {
      guard();
      pushSearchResults(search, [['type', 'anyof', 'CustInvc'], 'AND', ['applyingtransaction', 'anyof', paymentId], 'AND', ['mainline', 'is', 'T']], 'payment-applied-invoice', records, warnings);
      guard();
    }
    if (!query) {
      pushJourneyWarning(warnings, 'Payment ancestry and order fulfillments require N/query; only directly observed relationships are available.');
      return;
    }
    parents(ids('invoice'), 'CustInvc', 'SalesOrd', 'OrdBill', true);
    var orders = ids('salesorder');
    parents(orders, 'SalesOrd', 'Estimate', 'EstInvc', true);
    parents(orders, 'SalesOrd', 'Opprtnty', null, true);
    parents(ids('estimate'), 'Estimate', 'Opprtnty', 'OppEst', true);
    readOrderFulfillments(query, orders.map(function (id) { return { recordId: id }; }), records, warnings, guard);
    guard();
    // Keep explicit downstream links (e.g. a return) separate from payment applications.
    readJourneyEdges(query, "SELECT DISTINCT t.id, t.type, t.tranid, t.status FROM NextTransactionLineLink ntll JOIN transaction t ON t.id = ntll.nextdoc JOIN transaction v ON v.id = ntll.previousdoc WHERE ntll.previousdoc = ? AND v.type = 'CustPymt' AND t.id <> ? AND t.type <> 'CustInvc' ORDER BY t.id", [paymentId, paymentId], 50, warnings, 'Payment downstream line links').forEach(function (row) {
      pushUniqueJourneyRecord(records, searchRecordFromSuiteQlRow(row, 'line-link-next'), warnings);
    });
    guard();
  }

  function readSalesJourney(query, current, records, warnings, guard) {
    var opp = 'Opprtnty', quote = 'Estimate', order = 'SalesOrd', ship = 'ItemShip', bill = 'CustInvc';
    var pay = 'CustPymt', rma = 'RtnAuth', receipt = 'ItemRcpt', credit = 'CustCred';
    var root = [opp, quote, order, ship, bill, pay, rma, receipt, credit].find(function (code) {
      return normalizeTransactionRecordType(code) === current.recordType;
    });
    if (!root || !query) return;
    var admitted = new Map();
    function admit(type, id) {
      if (!admitted.has(type)) admitted.set(type, new Set());
      admitted.get(type).add(id);
    }
    admit(root, current.recordId);
    if (root === pay) records.forEach(function (record) {
      if (record.relationship === 'payment-applied-invoice') admit(bill, record.recordId);
    });

    // Each call follows one directed transformation over a bounded frontier. The caller chooses
    // the direction once per stage; a payment discovered from an invoice cannot introduce another invoice.
    function step(viaType, nextType, backward, linkType) {
      if (!admitted.has(viaType) || records.length >= TRANSACTION_JOURNEY_RECORD_LIMIT) return;
      var viaIds = Array.from(admitted.get(viaType));
      var label = 'Sales Journey ' + viaType + ' to ' + nextType;
      if (viaIds.length > 20) pushJourneyWarning(warnings, label + ' reached the 20-document expansion limit.');
      viaIds = viaIds.slice(0, 20);
      var marks = viaIds.map(function () { return '?'; }).join(', ');
      var parts = [], limit = nextType === ship ? 100 : 40, edges = new Map();
      function source(table, parent, child, kind) {
        var from = backward ? child : parent, to = backward ? parent : child;
        parts.push({ sql: 'SELECT l.' + from + ' AS viaid, l.' + to + ' AS neighborid FROM ' + table + ' l WHERE l.' + from + ' IN (' + marks + ')' + (kind ? ' AND l.linktype = ?' : ''),
          params: kind ? viaIds.concat(kind) : viaIds });
      }
      if (linkType !== 'Payment') source('transactionline', 'createdfrom', 'transaction');
      if (linkType) {
        source('NextTransactionLineLink', 'previousdoc', 'nextdoc', linkType);
        source('PreviousTransactionLineLink', 'previousdoc', 'nextdoc', linkType);
      }
      function read(sources) {
        guard();
        var sql = 'SELECT DISTINCT t.id, t.type, t.tranid, t.status, e.viaid FROM (' + sources.map(function (p) { return p.sql; }).join(' UNION ALL ')
          + ') e JOIN transaction t ON t.id = e.neighborid JOIN transaction v ON v.id = e.viaid WHERE v.type = ? AND t.type = ? ORDER BY t.id, e.viaid';
        var params = sources.flatMap(function (p) { return p.params; }).concat(viaType, nextType);
        var rows = query.runSuiteQL({ query: 'SELECT * FROM (' + sql + ') WHERE ROWNUM <= ' + (limit + 1), params: params }).asMappedResults();
        guard();
        if (rows.length > limit) pushJourneyWarning(warnings, label + ' reached the ' + limit + '-relationship limit.');
        rows.slice(0, limit).forEach(function (row) {
          var viaId = serialize(row.viaid), id = serialize(row.id);
          if (row.type !== nextType || viaIds.indexOf(viaId) < 0 || !/^[1-9]\d{0,19}$/.test(id) || id === current.recordId || id === viaId) return;
          edges.set(id + ':' + viaId, row);
        });
      }
      try { read(parts); } catch (error) {
        guard();
        // A denied table must not mask relations visible through another representation.
        if (parts.length === 1) pushJourneyWarning(warnings, label + ' SuiteQL unavailable: ' + error);
        else parts.forEach(function (part) {
          try { read([part]); } catch (failure) { guard(); pushJourneyWarning(warnings, label + ' SuiteQL unavailable: ' + failure); }
        });
      }
      if (edges.size > limit) pushJourneyWarning(warnings, label + ' reached the ' + limit + '-relationship limit.');
      Array.from(edges.values()).slice(0, limit).forEach(function (row) {
        var record = searchRecordFromSuiteQlRow(row, 'journey-edge');
        record.viaRecordType = normalizeTransactionRecordType(viaType);
        record.viaRecordId = serialize(row.viaid);
        if (nextType === ship) {
          record.parentSalesOrderId = record.viaRecordId;
          // The direct reader may have already emitted exactly this fulfillment/order pair.
          if (records.some(function (r) { return r.recordType === record.recordType && r.recordId === record.recordId && r.parentSalesOrderId === record.viaRecordId; })) return;
        }
        var before = records.length;
        pushUniqueJourneyRecord(records, record, warnings);
        if (records.length > before) admit(nextType, record.recordId);
      });
    }
    function parent(via, type, linkType) { step(via, type, true, linkType); }
    function child(via, type, linkType) { step(via, type, false, linkType); }
    var sales = [opp, quote, order, ship].indexOf(root) >= 0, returns = [credit, receipt, rma].indexOf(root) >= 0;
    if (root !== pay) {
      parent(credit, rma, 'OrdBill');
      parent(receipt, rma, 'ShipRcpt');
      parent(credit, bill);
      parent(rma, bill, 'SaleRet');
      parent(rma, order);
      parent(bill, order, 'OrdBill');
      parent(ship, order, 'ShipRcpt');
      parent(order, quote, 'EstInvc');
      parent(order, opp);
      parent(quote, opp, 'OppEst');
      if (root === opp) {
        child(opp, quote, 'OppEst');
        child(opp, order);
      }
      if (root === opp || root === quote) child(quote, order, 'EstInvc');
      if (sales) {
        child(order, bill, 'OrdBill');
        child(order, rma);
      }
      child(order, ship, 'ShipRcpt');
      child(bill, pay, 'Payment');
    }
    if (!returns) {
      child(bill, rma, 'SaleRet');
      child(bill, credit);
    }
    child(rma, receipt, 'ShipRcpt');
    child(rma, credit, 'OrdBill');
  }

  function readJourneyTitles(query, current, records, warnings, guard) {
    if (!query) return;
    var targets = [current].concat(records), ids = Array.from(new Set(targets.map(function (r) { return r.recordId; })));
    guard();
    var rows = runSuiteQlRows(query, 'SELECT id, type, title FROM transaction WHERE id IN (' + ids.map(function () { return '?'; }).join(', ') + ') AND title IS NOT NULL AND ROWNUM <= 201', ids, warnings, 'Transaction titles');
    guard();
    var titles = new Map();
    rows.slice(0, 201).forEach(function (r) { titles.set(normalizeTransactionRecordType(r.type) + ':' + serialize(r.id), boundedJourneyText(r.title, 256)); });
    targets.forEach(function (record) { var title = titles.get(record.recordType + ':' + record.recordId); if (title) record.title = title; });
  }

  function pushSuiteQlTransactionLineRelationships(queryModule, recordId, recordType, current, records, warnings) {
    if (!queryModule) return;
    var currentRows = runSuiteQlRows(queryModule, 'SELECT id, type, tranid, status FROM transaction WHERE id = ?', [recordId], warnings, 'current transaction detail');
    if (currentRows.length) {
      current.tranId = boundedJourneyText(currentRows[0].tranid, 256);
      current.statusText = boundedJourneyText(currentRows[0].status, 2000);
      current.text = recordType + (current.tranId ? ' ' + current.tranId : ' #' + recordId);
    }

    if (recordType === 'customerpayment') return;
    var sourceRows = readJourneyEdges(queryModule,
      'SELECT DISTINCT tl.createdfrom AS id, t.type, t.tranid, t.status FROM transactionline tl JOIN transaction t ON t.id = tl.createdfrom WHERE tl.transaction = ? AND tl.createdfrom IS NOT NULL AND tl.createdfrom <> ? ORDER BY tl.createdfrom',
      [recordId, recordId], 20, warnings, 'transactionLine Created From');
    var sourceIds = [];
    sourceRows.forEach(function (row) {
      var sourceId = serialize(row.id);
      if (!/^[1-9]\d{0,19}$/.test(sourceId) || sourceId === recordId) return;
      if ((recordType !== 'itemreceipt' || row.type === 'PurchOrd') && sourceIds.indexOf(sourceId) < 0) sourceIds.push(sourceId);
      pushUniqueJourneyRecord(records, searchRecordFromSuiteQlRow(row, 'created-from'), warnings);
    });

    var previousRows = readJourneyEdges(queryModule,
      'SELECT ptll.previousdoc AS id, t.type, t.tranid, t.status, MAX(CASE WHEN ptll.linktype = \'OrdBill\' THEN 1 ELSE 0 END) AS orderbill FROM PreviousTransactionLineLink ptll JOIN transaction t ON t.id = ptll.previousdoc WHERE ptll.nextdoc = ? AND ptll.previousdoc <> ? GROUP BY ptll.previousdoc, t.type, t.tranid, t.status ORDER BY ptll.previousdoc',
      [recordId, recordId], 50, warnings, 'previous transaction line links');
    previousRows.forEach(function (row) {
      var orderBilled = recordType === 'invoice' && row.type === 'SalesOrd' && Number(row.orderbill) === 1;
      pushUniqueJourneyRecord(records, searchRecordFromSuiteQlRow(row, orderBilled ? 'created-from' : 'line-link-previous'), warnings);
    });

    if (recordType === 'invoice') {
      var orders = records.filter(function (record) {
        return record.recordType === 'salesorder' && record.relationship === 'created-from';
      });
      if (orders.length > 20) pushJourneyWarning(warnings, 'Fulfillment lookup reached the 20-source-order limit.');
      readOrderFulfillments(queryModule, orders.slice(0, 20), records, warnings);
    }

    // Only expand the open document here. Indirect sales branches require the typed reader below.
    if (recordType !== 'cashsale' && recordType !== 'itemreceipt') sourceIds = [];
    if (['estimate', 'opportunity', 'salesorder'].indexOf(recordType) >= 0) sourceIds.push(recordId);
    if (sourceIds.length) {
      var placeholders = sourceIds.map(function () { return '?'; }).join(', ');
      var descendants = readJourneyEdges(queryModule,
        'SELECT DISTINCT t.id, t.type, t.tranid, t.status, tl.createdfrom AS parentid FROM transaction t JOIN transactionline tl ON tl.transaction = t.id WHERE tl.createdfrom IN (' + placeholders + ') AND t.id <> ? ORDER BY t.id, tl.createdfrom',
        sourceIds.concat(recordId), 100, warnings, 'transactionLine downstream transactions');
      descendants.forEach(function (row) {
        var parentId = serialize(row.parentid);
        if (sourceIds.indexOf(parentId) < 0) return;
        var record = searchRecordFromSuiteQlRow(row, parentId === recordId ? 'created-from-current' : 'created-from-source');
        var sourceIsOrder = parentId === recordId ? recordType === 'salesorder' : records.some(function (candidate) {
          return candidate.recordId === parentId && candidate.recordType === 'salesorder' && candidate.relationship === 'created-from';
        });
        if (record.recordType === 'itemfulfillment' && sourceIsOrder) record.parentSalesOrderId = parentId;
        pushUniqueJourneyRecord(records, record, warnings);
      });
    }

    var nextRows = readJourneyEdges(queryModule,
      'SELECT ntll.nextdoc AS id, t.type, t.tranid, t.status, MAX(CASE WHEN ntll.linktype = \'ShipRcpt\' THEN 1 ELSE 0 END) AS shipment FROM NextTransactionLineLink ntll JOIN transaction t ON t.id = ntll.nextdoc WHERE ntll.previousdoc = ? AND ntll.nextdoc <> ? GROUP BY ntll.nextdoc, t.type, t.tranid, t.status ORDER BY ntll.nextdoc',
      [recordId, recordId], 50, warnings, 'next transaction line links');
    nextRows.forEach(function (row) {
      var record = searchRecordFromSuiteQlRow(row, 'line-link-next');
      if (recordType === 'salesorder' && record.recordType === 'itemfulfillment' && Number(row.shipment) === 1) record.parentSalesOrderId = recordId;
      pushUniqueJourneyRecord(records, record, warnings);
    });
  }

  // A shell request is executed in the browser-authenticated top document. Read only its live native transaction.
  function captureJourneyTransactionForm(payload) {
    var shell = new URL(window.location.href), native = new URL(payload.url);
    var route = /^\/next\/(opportunity|estimate|sales-order|item-fulfillment|invoice|customer-payment|return-authorization|item-receipt|credit-memo)\/([1-9]\d{0,19})\/?$/.exec(shell.pathname);
    function viewOnly(url) {
      return ['e', 'edit'].every(function (key) { return url.searchParams.getAll(key).every(function (value) { return /^(?:f|false|0)$/i.test(value); }); });
    }
    if (window !== window.top || !route || shell.hash || route[1].replace(/-/g, '') !== payload.recordType || !viewOnly(shell) || shell.origin !== native.origin || route[2] !== payload.recordId || native.searchParams.getAll('id').length !== 1
      || shell.searchParams.getAll('id').some(function (id) { return id !== route[2]; })) throw new Error('Transaction shell target changed.');
    var frames = document.querySelectorAll('iframe#classicIframe');
    var frame = frames.length === 1 && frames[0], doc = frame && frame.contentDocument, owner = doc && doc.defaultView;
    var hostRoot = document.documentElement, hostBody = document.body, root = doc && doc.documentElement, body = doc && doc.body;
    var href = owner && owner.location.href, source = new URL(href || 'about:blank');
    if (!owner || !viewOnly(source) || source.searchParams.getAll('classicIframe').join() !== 'T'
      || source.searchParams.getAll('id').join() !== payload.recordId || source.hash || owner.performance.timeOrigin !== payload.documentTimeOrigin
      || source.origin !== native.origin || source.pathname !== native.pathname) throw new Error('A matching native transaction is unavailable.');
    var entries = owner.performance.getEntriesByType('navigation');
    var committed = entries.length === 1 && parseTransactionJourneyTarget(entries[0].name);
    if (!committed || !viewOnly(committed.url) || committed.url.origin !== source.origin || committed.url.pathname !== source.pathname
      || committed.url.searchParams.getAll('id').join() !== payload.recordId || committed.url.searchParams.getAll('classicIframe').join() !== 'T') {
      throw new Error('Native transaction navigation was not confirmed.');
    }
    var recordModule;
    function guard(checkInitialIdentity) {
      var currentFrames = document.querySelectorAll('iframe#classicIframe');
      if (Date.now() >= directRequest.expiresAt || window.location.href !== shell.href || document.documentElement !== hostRoot || document.body !== hostBody
        || currentFrames.length !== 1 || currentFrames[0] !== frame || !frame.isConnected || frame.hasAttribute('sandbox') || frame.hasAttribute('srcdoc')
        || frame.closest('[data-nsp-injected],[data-nsp-overlay-portal],[data-nsp-shadow-surface],[id^="nsp-"]')
        || frame.src !== href || frame.contentWindow !== owner || frame.contentDocument !== doc || owner.document !== doc || owner.frameElement !== frame
        || owner.top !== window || owner.location.href !== href || doc.documentElement !== root || doc.body !== body || !body || !body.isConnected) throw new Error('Transaction form changed.');
      if (recordModule) {
        var record = recordModule.get();
        var type = record && record.type, id = record && record.id != null ? String(record.id) : '';
        if (type && type !== payload.recordType || id && id !== payload.recordId) throw new Error('Transaction record identity changed.');
        if (!type || !id) {
          // Only the first pre-query check may request another attempt while NetSuite initializes.
          throw new Error(checkInitialIdentity ? 'Native transaction identity is not ready.' : 'Transaction record identity changed.');
        }
      }
    }
    function load(names) {
      guard();
      var timer;
      return new Promise(function (resolve, reject) {
        if (typeof owner.require !== 'function') return reject(new Error('Native transaction modules are unavailable.'));
        timer = setTimeout(function () { reject(new Error('Native transaction verification timed out.')); }, Math.max(1, directRequest.expiresAt - Date.now()));
        owner.require(names, function () { resolve(Array.from(arguments)); }, reject);
      }).finally(function () { clearTimeout(timer); }).then(function (modules) { guard(); return modules; });
    }
    guard();
    return { owner: owner, load: load, guard: guard, verify: async function () {
      if (typeof owner.require !== 'function') throw new Error('Native transaction identity is not ready.');
      recordModule = (await load(['N/currentRecord']))[0];
      if (!recordModule || typeof recordModule.get !== 'function') throw new Error('Native transaction identity is unavailable.');
      guard(true);
    } };
  }

  async function readTransactionJourney(payload) {
    var form = payload.documentTimeOrigin === undefined ? null : captureJourneyTransactionForm(payload);
    var target = assertTransactionJourneyTarget(payload, form && form.owner);
    var readHref = window.location.href, readRoot = document.documentElement, readBody = document.body;
    function guard() {
      if (Date.now() >= directRequest.expiresAt || window.location.href !== readHref || document.documentElement !== readRoot || document.body !== readBody) throw new Error('Transaction view changed during relationship read.');
      if (form) form.guard();
    }
    if (form) await form.verify();
    var load = form ? form.load : loadModules;
    var fromUrl = inferTransactionRecordFromUrl(target.url.toString());
    var recordId = target.recordId;
    var recordType = target.recordType;
    var warnings = [];
    var relatedTransactions = [];
    var current = normalizeSearchRecord(
      {
        recordId: recordId,
        recordType: recordType,
        url: fromUrl.url || location.href,
      },
      'current',
    );

    var searchModule = null;
    var queryModule = null;
    try {
      searchModule = (await load(['N/search']))[0];
    } catch (error) {
      warnings.push('N/search fallback unavailable: ' + (error && error.message ? error.message : String(error)));
    }
    try {
      queryModule = (await load(['N/query']))[0];
    } catch (error) {
      warnings.push('N/query relationship enrichment unavailable: ' + (error && error.message ? error.message : String(error)));
    }

    guard();
    if (queryModule) {
      var nativeQuery = queryModule, reads = 0;
      queryModule = { runSuiteQL: function (options) {
        guard();
        if (reads >= 64) {
          pushJourneyWarning(warnings, 'Transaction Journey reached the 64-query read limit.');
          return { asMappedResults: function () { return []; } };
        }
        reads += 1;
        var result = nativeQuery.runSuiteQL(options);
        return { asMappedResults: function () { guard(); var rows = result.asMappedResults(); guard(); return rows; } };
      } };
    }
    pushSuiteQlTransactionLineRelationships(queryModule, recordId, recordType, current, relatedTransactions, warnings);

    if (recordType === 'customerpayment') readPaymentJourney(queryModule, searchModule, recordId, relatedTransactions, warnings, guard);
    readSalesJourney(queryModule, current, relatedTransactions, warnings, guard);
    guard();
    var needsOrderFallback = recordType === 'invoice' && (!queryModule || warnings.some(function (warning) {
      return warning.indexOf('SuiteQL unavailable') >= 0;
    }));
    if (searchModule) {
      if (needsOrderFallback) pushJourneyWarning(warnings, 'N/search can check fulfillments for a verified header Sales Order. Additional line-level source orders may be unavailable.');
      try {
        var lookup = searchModule.lookupFields({
          type: recordType,
          id: recordId,
          columns: recordType === 'opportunity' ? ['tranid'] : ['tranid', 'status', 'entity', 'createdfrom'],
        });
        current.tranId = current.tranId || serialize(lookup.tranid);
        current.statusText = current.statusText || serialize(getSelectObject(lookup.status).text || lookup.status);
        current.text = (recordType || current.recordType || 'transaction') + (current.tranId ? ' ' + current.tranId : ' #' + recordId);
        var createdFrom = getSelectObject(lookup.createdfrom);
        if (createdFrom.value && recordType !== 'customerpayment') {
          var sourceId = serialize(createdFrom.value);
          var createdFromType = normalizeTransactionRecordType(createdFrom.text);
          var knownOrder = relatedTransactions.some(function (record) {
            return record.recordId === sourceId && record.recordType === 'salesorder' && record.relationship === 'created-from';
          });
          if (recordType === 'invoice' && (needsOrderFallback || !knownOrder) && /^[1-9]\d{0,19}$/.test(sourceId)) {
            // A display label can contain any text. Confirm its transaction type by internal ID.
            guard();
            pushSearchResults(searchModule,
              [['internalid', 'anyof', sourceId], 'AND', ['type', 'anyof', 'SalesOrd'], 'AND', ['mainline', 'is', 'T']],
              'created-from', relatedTransactions, warnings);
            if (relatedTransactions.some(function (record) {
              return record.recordId === sourceId && record.recordType === 'salesorder' && record.relationship === 'created-from';
            })) {
              if (!knownOrder && !needsOrderFallback) {
                pushJourneyWarning(warnings, 'N/search supplied a header source order. Additional line-level source orders may be unavailable.');
              }
              guard();
              pushSearchResults(searchModule,
                [['createdfrom', 'anyof', sourceId], 'AND', ['type', 'anyof', 'ItemShip'], 'AND', ['mainline', 'is', 'T']],
                'created-from-source', relatedTransactions, warnings, sourceId);
            }
          }
          if ((recordType !== 'invoice' || createdFromType !== 'salesorder') && /^[1-9]\d{0,19}$/.test(sourceId) && !relatedTransactions.some(function (r) {
            return r.relationship === 'created-from' && r.recordId === sourceId;
          })) {
            guard();
            pushSearchResults(searchModule, [['internalid', 'anyof', sourceId], 'AND', ['mainline', 'is', 'T']], 'created-from', relatedTransactions, warnings);
          }
          if (recordType === 'invoice' && createdFromType === 'salesorder' && !relatedTransactions.some(function (record) {
            return record.recordId === sourceId && record.recordType === 'salesorder' && record.relationship === 'created-from';
          })) {
            pushJourneyWarning(warnings, 'The header source could not be verified as a Sales Order.');
          }
        }
      } catch (error) {
        warnings.push('Current transaction lookup unavailable: ' + (error && error.message ? error.message : String(error)));
      }

      guard();
      var skipPaymentInvoices = recordType === 'customerpayment' ? [['type', 'noneof', 'CustInvc'], 'AND'] : [];
      pushSearchResults(
        searchModule,
        skipPaymentInvoices.concat([['createdfrom', 'anyof', recordId], 'AND', ['mainline', 'is', 'T']]),
        'created-from-current',
        relatedTransactions,
        warnings,
        recordType === 'salesorder' ? recordId : undefined,
      );
      guard();
      pushSearchResults(
        searchModule,
        skipPaymentInvoices.concat([['appliedtotransaction', 'anyof', recordId], 'AND', ['mainline', 'is', 'T']]),
        'applied-to-current',
        relatedTransactions,
        warnings,
      );
    }

    if (relatedTransactions.length >= TRANSACTION_JOURNEY_RECORD_LIMIT) pushJourneyWarning(warnings, 'Transaction relationships reached the ' + TRANSACTION_JOURNEY_RECORD_LIMIT + '-record limit.');
    readJourneyTitles(queryModule, current, relatedTransactions, warnings, guard);
    guard();
    assertTransactionJourneyTarget(payload, form && form.owner);
    return {
      current: current,
      relatedTransactions: relatedTransactions.slice(0, TRANSACTION_JOURNEY_RECORD_LIMIT),
      warnings: warnings.slice(0, TRANSACTION_JOURNEY_WARNING_LIMIT).map(function (warning) {
        return boundedJourneyText(warning, 2000);
      }),
    };
  }

  async function runSuiteQl(payload) {
    var query = String(payload && payload.query ? payload.query : '');
    if (!isReadOnlySuiteQl(query)) {
      throw new Error('Only a single read-only SELECT/WITH SuiteQL statement is allowed.');
    }
    var queryModule = null;
    try {
      var modules = await loadModules(['N/query']);
      queryModule = modules[0];
    } catch (_e) {
      // RequireJS not available on this page (e.g. dashboards)
    }
    if (queryModule && typeof queryModule.runSuiteQL === 'function') {
      var resultSet = queryModule.runSuiteQL({
        query: query,
        pageSize: Number(payload && payload.pageSize) || 100,
      });
      var rows = resultSet.asMappedResults ? resultSet.asMappedResults() : [];
      var first = rows[0] || {};
      return { columns: Object.keys(first), rows: rows };
    }
    var response = await fetch('/services/rest/query/v1/suiteql', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Prefer': 'transient',
      },
      body: JSON.stringify({ q: query }),
    });
    if (!response.ok) {
      var errText = await response.text().catch(function () { return ''; });
      throw new Error('SuiteQL HTTP ' + response.status + ': ' + (errText || response.statusText));
    }
    var json = await response.json();
    var restRows = (json && Array.isArray(json.items)) ? json.items : [];
    var restFirst = restRows[0] || {};
    return { columns: Object.keys(restFirst), rows: restRows };
  }

  function escapeCssIdentifier(value) {
    var text = String(value || '');
    if (window.CSS && typeof CSS.escape === 'function') return CSS.escape(text);
    return text.replace(/["\\]/g, '\\$&');
  }

  function escapeCssAttribute(value) {
    return String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function normalizeFieldHelpOption(option) {
    if (!option) return null;
    if (Array.isArray(option)) {
      var arrayValue = serialize(option[0]).trim().slice(0, 2000);
      var arrayText = serialize(option[1] || option[0]).trim().slice(0, 2000);
      return arrayValue || arrayText ? { value: arrayValue, text: arrayText || arrayValue } : null;
    }
    if (typeof option === 'object') {
      var rawVal = typeof option.getId === 'function'
        ? option.getId()
        : (option.value !== undefined ? option.value : (option.id !== undefined ? option.id : (option.internalId !== undefined ? option.internalId : (option.internalid !== undefined ? option.internalid : (option.key !== undefined ? option.key : option[0])))));
      var rawTxt = typeof option.getText === 'function'
        ? option.getText()
        : (option.text !== undefined ? option.text : (option.label !== undefined ? option.label : (option.name !== undefined ? option.name : (option.display !== undefined ? option.display : (option.displayValue !== undefined ? option.displayValue : (option[1] !== undefined ? option[1] : rawVal))))));
      var objectValue = serialize(rawVal).trim().slice(0, 2000);
      var objectText = serialize(rawTxt).trim().slice(0, 2000);
      return objectValue || objectText ? { value: objectValue, text: objectText || objectValue } : null;
    }
    var text = serialize(option).trim().slice(0, 2000);
    return text ? { value: text, text: text } : null;
  }

  function addFieldHelpOptions(target, source) {
    var rows = Array.isArray(source)
      ? source
      : source && typeof source === 'object'
        ? Object.keys(source).map(function (key) { return source[key]; })
        : [];
    rows.slice(0, 500).forEach(function (row) {
      if (target.length >= 500) return;
      var option = normalizeFieldHelpOption(row);
      if (option) target.push(option);
    });
  }

  function addFieldHelpDropdownArrayOptions(target, dropdown) {
    if (!dropdown) return;
    if (typeof dropdown.buildArray === 'function' && (!Array.isArray(dropdown.valueArray) || !dropdown.valueArray.length)) {
      try { dropdown.buildArray(); } catch (_error) {}
    }
    if (typeof dropdown.build === 'function' && (!Array.isArray(dropdown.valueArray) || !dropdown.valueArray.length)) {
      try { dropdown.build(); } catch (_error) {}
    }
    if (Array.isArray(dropdown.valueArray)) {
      var textArray = Array.isArray(dropdown.textArray) ? dropdown.textArray : [];
      for (var index = 0; index < dropdown.valueArray.length && target.length < 500; index += 1) {
        var value = serialize(dropdown.valueArray[index]).trim().slice(0, 2000);
        var text = serialize(textArray[index] || dropdown.valueArray[index]).trim().slice(0, 2000);
        if (value || text) target.push({ value: value, text: text || value });
      }
    }
    if (Array.isArray(dropdown.itemArray)) {
      for (var itemIdx = 0; itemIdx < dropdown.itemArray.length && target.length < 500; itemIdx += 1) {
        var item = dropdown.itemArray[itemIdx];
        if (item) {
          var itemVal = serialize(item.value !== undefined ? item.value : item.id !== undefined ? item.id : item.name).trim().slice(0, 2000);
          var itemTxt = serialize(item.text !== undefined ? item.text : item.name !== undefined ? item.name : itemVal).trim().slice(0, 2000);
          if (itemVal || itemTxt) target.push({ value: itemVal, text: itemTxt || itemVal });
        }
      }
    }
    if (Array.isArray(dropdown.options)) {
      for (var optIdx = 0; optIdx < dropdown.options.length && target.length < 500; optIdx += 1) {
        var opt = dropdown.options[optIdx];
        if (opt && typeof opt === 'object') {
          var ov = serialize(opt.value !== undefined ? opt.value : opt.id).trim().slice(0, 2000);
          var ot = serialize(opt.text !== undefined ? opt.text : opt.name || ov).trim().slice(0, 2000);
          if (ov || ot) target.push({ value: ov, text: ot || ov });
        }
      }
    }
    if (Array.isArray(dropdown.values)) {
      for (var vIdx = 0; vIdx < dropdown.values.length && target.length < 500; vIdx += 1) {
        var vEntry = dropdown.values[vIdx];
        if (vEntry && typeof vEntry === 'object') {
          var valV = serialize(vEntry.value !== undefined ? vEntry.value : vEntry.id).trim().slice(0, 2000);
          var txtV = serialize(vEntry.text !== undefined ? vEntry.text : vEntry.name || valV).trim().slice(0, 2000);
          if (valV || txtV) target.push({ value: valV, text: txtV || valV });
        } else if (vEntry) {
          var sVal = serialize(vEntry).trim().slice(0, 2000);
          if (sVal) target.push({ value: sVal, text: sVal });
        }
      }
    }
    if (typeof dropdown.getOptions === 'function') {
      try {
        var gotOpts = dropdown.getOptions();
        if (Array.isArray(gotOpts) && gotOpts.length) addFieldHelpOptions(target, gotOpts);
      } catch (_gErr) {}
    }
  }

  function parseScriptOptionsInto(target, content, fieldId) {
    if (!content || !fieldId) return;
    var escaped = fieldId.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
    var scriptBlockRegex = new RegExp('(?:var\\s+)?(?:inpt_' + escaped + '|' + escaped + ')(?:_fs)?_options\\s*=\\s*(\\[[\\s\\S]*?\\]);', 'i');
    var blockMatch = content.match(scriptBlockRegex);
    if (blockMatch && blockMatch[1]) {
      var blockContent = blockMatch[1];
      var pairRegex = /\[\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|(-?\d+))\s*,\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|(-?\d+))\s*\]/g;
      var pairMatch;
      var foundPairs = 0;
      while ((pairMatch = pairRegex.exec(blockContent)) !== null && target.length < 500) {
        var val = (pairMatch[1] !== undefined ? pairMatch[1] : pairMatch[2] !== undefined ? pairMatch[2] : pairMatch[3] || '').trim();
        var txt = (pairMatch[4] !== undefined ? pairMatch[4] : pairMatch[5] !== undefined ? pairMatch[5] : pairMatch[6] || val).trim();
        if (val || txt) {
          target.push({ value: val, text: txt || val });
          foundPairs++;
        }
      }
      if (foundPairs > 0) return;
    }

    var addOptRegex = new RegExp('(?:' + escaped + '|inpt_' + escaped + ')\\.addOption\\(\\s*(?:\'((?:[^\'\\\\]|\\\\.)*)\'|"((?:[^"\\\\]|\\\\.)*)"|(-?\\d+))\\s*,\\s*(?:\'((?:[^\'\\\\]|\\\\.)*)\'|"((?:[^"\\\\]|\\\\.)*)"|(-?\\d+))', 'g');
    var m;
    while ((m = addOptRegex.exec(content)) !== null && target.length < 500) {
      var optVal = (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3] || '').trim();
      var optTxt = (m[4] !== undefined ? m[4] : m[5] !== undefined ? m[5] : m[6] || optVal).trim();
      if (optVal || optTxt) {
        target.push({ value: optVal, text: optTxt || optVal });
      }
    }
  }

  function parseFieldHelpDataOptions(value) {
    if (!value) return [];
    try {
      var parsed = JSON.parse(String(value));
      var options = [];
      addFieldHelpOptions(options, parsed);
      return options;
    } catch (_error) {
      return [];
    }
  }

  function dedupeFieldHelpOptions(options) {
    var seen = {};
    var result = [];
    options.forEach(function (option) {
      if (result.length >= 500) return;
      var key = option.value + '\u0000' + option.text;
      if (seen[key]) return;
      seen[key] = true;
      result.push(option);
    });
    return result;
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

  function canSetFieldHelpDomValue(fieldId) {
    var escapedId = escapeCssIdentifier(fieldId);
    var escapedAttr = escapeCssAttribute(fieldId);
    var hidden = document.querySelector(
      'input[type="hidden"][id^="hddn_' + escapedId + '"], input[type="hidden"][name="' + escapedAttr + '"]',
    );
    var namedInput = document.querySelector(
      'input[name="' + escapedAttr + '"], select[name="' + escapedAttr + '"], textarea[name="' + escapedAttr + '"], input#inpt_' + escapedId + ', input[name="inpt_' + escapedAttr + '"]',
    );
    // A VIEW value span is field evidence, not a setter. Match the native value
    // controls used by the typed writer; never advertise arbitrary DOM nodes.
    return [findFieldHelpElement(fieldId), hidden, namedInput].some(function (element) {
      if (!element || !/^(?:INPUT|SELECT|TEXTAREA)$/.test(element.tagName) || !('value' in element)) return false;
      return element.tagName !== 'INPUT' || !/^(?:button|submit|reset|image|file)$/i.test(element.type);
    });
  }

  function findFieldHelpDisplayInput(fieldId) {
    var escapedId = escapeCssIdentifier(fieldId);
    var escapedAttr = escapeCssAttribute('inpt_' + fieldId);
    return document.querySelector(
      'input[name="' + escapedAttr + '"], input[id^="inpt_' + escapedId + '"], #' + escapedId + '_fs input[role="combobox"]',
    );
  }

  function isFieldHelpDropdownChromeText(value) {
    var normalized = serialize(value).replace(/\s+/g, ' ').trim();
    return /^More Options\b/i.test(normalized) || /\binitializeDropdowns\b|\bExtensibleField\b|\bdropdown/i.test(normalized);
  }

  function getFieldHelpWrapper(fieldId) {
    var escapedId = escapeCssIdentifier(fieldId);
    var labelSelector =
      '#' + escapedId + '_fs_lbl, #' + escapedId + '_fs_lbl_uir_label, #' + escapedId + '_lbl, #' + escapedId + '_lbl_uir_label';
    var label = document.querySelector(labelSelector);
    var wrapper = label && label.closest
      ? label.closest('.uir-field-wrapper, [data-field-name], [data-nsps-type="field"], tr, td')
      : null;
    if (!wrapper) {
      var element = findFieldHelpElement(fieldId);
      wrapper = element && element.closest
        ? element.closest('.uir-field-wrapper, [data-field-name], [data-nsps-type="field"], tr, td')
        : null;
    }
    return { label: label, wrapper: wrapper };
  }

  function readFieldHelpVisibleWrapperText(fieldId) {
    var escapedId = escapeCssIdentifier(fieldId);
    var wrapperInfo = getFieldHelpWrapper(fieldId);
    var label = wrapperInfo.label;
    var wrapper = wrapperInfo.wrapper;
    if (!wrapper) return '';

    var clone = wrapper.cloneNode(true);
    Array.prototype.forEach.call(
      clone.querySelectorAll(
        [
          'script',
          'style',
          'svg',
          'title',
          'input',
          'select',
          'textarea',
          '.ddarrowSpan',
          '.dropdownArrow',
          '.uir-field-widget',
          '[aria-hidden="true"]',
          '[data-nsps-type="field_label"]',
          '.uir-label',
          '#' + escapedId + '_fs_lbl',
          '#' + escapedId + '_fs_lbl_uir_label',
          '#' + escapedId + '_lbl',
          '#' + escapedId + '_lbl_uir_label',
        ].join(','),
      ),
      function (node) {
        node.remove();
      },
    );

    var text = serialize(clone.textContent || '').trim();
    var labelText = serialize(label && label.textContent ? label.textContent : '').trim();
    if (labelText && text.toLowerCase().indexOf(labelText.toLowerCase()) === 0) {
      text = text.slice(labelText.length).trim();
    }
    return isFieldHelpDropdownChromeText(text) ? '' : text;
  }

  function isFieldHelpSelectLike(fieldId, element) {
    var wrapperInfo = getFieldHelpWrapper(fieldId);
    var wrapper = wrapperInfo.wrapper;
    var declaredType = serialize(
      (wrapper && (wrapper.getAttribute('data-field-type') || wrapper.getAttribute('data-fieldtype'))) ||
        (element && element.getAttribute && element.getAttribute('data-fieldtype')),
    ).toLowerCase();
    return declaredType === 'select' || declaredType === 'multiselect';
  }

  function readFieldHelpDomValue(fieldId) {
    var escapedId = escapeCssIdentifier(fieldId);
    var escapedAttr = escapeCssAttribute(fieldId);
    var hidden = document.querySelector(
      'input[type="hidden"][name="' + escapedAttr + '"], input[type="hidden"]#' + escapedId + ', input[type="hidden"][id^="hddn_' + escapedId + '"]'
    );
    if (hidden && 'value' in hidden && hidden.value && !isFieldHelpDropdownChromeText(hidden.value)) {
      var raw = serialize(hidden.value).trim();
      if (raw.indexOf('\u0005') >= 0) {
        return raw.split('\u0005').map(function (s) { return s.trim(); }).filter(Boolean).join(',');
      }
      return raw;
    }
    var element = findFieldHelpElement(fieldId);
    if (element && element.tagName === 'SELECT') {
      if (element.multiple) {
        var selected = Array.prototype.filter.call(element.options || [], function (opt) { return opt.selected; });
        if (selected.length) return selected.map(function (opt) { return opt.value.trim(); }).filter(Boolean).join(',');
      }
      return serialize(element.value).trim();
    }
    var wrapperInfo = getFieldHelpWrapper(fieldId);
    var wrapper = wrapperInfo.wrapper;
    var containers = [wrapper, document.getElementById(fieldId + '_val'), document.getElementById(fieldId + '_fs')].filter(Boolean);
    var ids = [];
    containers.forEach(function (cont) {
      var links = cont.querySelectorAll('a[href*="id="]');
      Array.prototype.forEach.call(links, function (link) {
        var href = link.getAttribute('href') || '';
        var match = href.match(/[?&]id=([1-9]\d*)/);
        if (match && match[1] && ids.indexOf(match[1]) === -1) {
          ids.push(match[1]);
        }
      });
    });
    if (ids.length) return ids.join(',');
    if (element && 'value' in element && element.type !== 'button' && element.type !== 'submit' && !element.name.startsWith('inpt_') && !element.id.startsWith('inpt_')) {
      return serialize(element.value).trim();
    }
    return '';
  }

  function readFieldHelpDomText(fieldId) {
    var display = findFieldHelpDisplayInput(fieldId);
    if (display && 'value' in display && display.value && !isFieldHelpDropdownChromeText(display.value)) return serialize(display.value);

    var element = findFieldHelpElement(fieldId);
    if (element && element.options && element.selectedIndex >= 0) {
      return serialize(element.options[element.selectedIndex].textContent || element.value);
    }
    var elementValue = element && 'value' in element ? serialize(element.value).trim() : '';
    if (element && (element.type === 'hidden' || isFieldHelpSelectLike(fieldId, element))) {
      var wrapperText = readFieldHelpVisibleWrapperText(fieldId);
      if (wrapperText && wrapperText !== elementValue) return wrapperText;
    }
    if (elementValue && !isFieldHelpDropdownChromeText(elementValue)) return elementValue;
    if (element && element.textContent) return serialize(element.textContent).trim();
    return '';
  }

  function readFieldHelpDomOptions(fieldId) {
    var options = [];
    var escapedId = escapeCssIdentifier(fieldId);
    var escapedAttr = escapeCssAttribute(fieldId);
    var select = document.getElementById(fieldId) || document.querySelector('select[name="' + escapedAttr + '"]');
    if (select && select.options) {
      addFieldHelpOptions(
        options,
        Array.prototype.map.call(select.options, function (option) {
          return { value: option.value, text: option.textContent || option.value };
        }),
      );
    }

    var dropdownNodes = document.querySelectorAll(
      '.ns-dropdown[data-name="' + escapedAttr + '"], [data-name="' + escapedAttr + '"][data-options], [data-fieldid="' +
        escapedAttr + '"][data-options], #' + escapedId + '_fs[data-options]',
    );
    Array.prototype.forEach.call(dropdownNodes, function (node) {
      addFieldHelpOptions(options, parseFieldHelpDataOptions(node.getAttribute('data-options')));
      addFieldHelpOptions(options, parseFieldHelpDataOptions(node.getAttribute('data-dropdown-options')));
    });

    var dropdownElements = [
      findFieldHelpDisplayInput(fieldId),
      document.getElementById(fieldId),
      document.getElementById('inpt_' + fieldId),
      document.getElementsByName(fieldId)[0],
      document.getElementsByName('inpt_' + fieldId)[0],
      document.getElementById(fieldId + '_fs'),
    ].filter(Boolean);

    dropdownElements.forEach(function (el) {
      if (!el) return;
      var directDd = el.dropdown || el.dd || el._dropdown || el._dd;
      if (directDd) {
        addFieldHelpDropdownArrayOptions(options, directDd);
        if (typeof directDd.getOptions === 'function') addFieldHelpOptions(options, directDd.getOptions());
        else addFieldHelpOptions(options, directDd.options || directDd.data || directDd.items);
      }
    });

    if (typeof window.dropdowns === 'object' && window.dropdowns !== null) {
      ['inpt_' + fieldId, fieldId, fieldId + '_fs'].forEach(function (ddName) {
        try {
          var dd = window.dropdowns[ddName];
          if (dd) {
            addFieldHelpDropdownArrayOptions(options, dd);
            if (typeof dd.getOptions === 'function') addFieldHelpOptions(options, dd.getOptions());
            else addFieldHelpOptions(options, dd.options || dd.data || dd.items);
          }
        } catch (_error) {}
      });
    }

    if (typeof window.getDropdown === 'function' || typeof window.getMultiDropdown === 'function') {
      var ddFns = [window.getDropdown, window.getMultiDropdown].filter(function (fn) { return typeof fn === 'function'; });
      dropdownElements.forEach(function (dropdownTarget) {
        ddFns.forEach(function (getDd) {
          try {
            var dropdown = getDd(dropdownTarget);
            if (!dropdown) return;
            addFieldHelpDropdownArrayOptions(options, dropdown);
            if (typeof dropdown.getOptions === 'function') addFieldHelpOptions(options, dropdown.getOptions());
            else addFieldHelpOptions(options, dropdown.options || dropdown.data || dropdown.items);
          } catch (_error) {}
        });
      });
    }

    var windowDropdownObjects = [
      window[fieldId + '_fs'],
      window['inpt_' + fieldId + '_fs'],
      window[fieldId],
      window['inpt_' + fieldId],
    ];
    windowDropdownObjects.forEach(function (obj) {
      if (obj && typeof obj === 'object') {
        addFieldHelpDropdownArrayOptions(options, obj);
        if (typeof obj.getOptions === 'function') addFieldHelpOptions(options, obj.getOptions());
      }
    });

    var windowOptionsArrays = [
      window[fieldId + '_fs_options'],
      window['inpt_' + fieldId + '_fs_options'],
      window[fieldId + '_options'],
      window['inpt_' + fieldId + '_options'],
    ];
    try {
      var classicFrame = document.getElementById('classicIframe');
      if (classicFrame && classicFrame.contentWindow) {
        windowOptionsArrays.push(
          classicFrame.contentWindow[fieldId + '_fs_options'],
          classicFrame.contentWindow['inpt_' + fieldId + '_fs_options'],
          classicFrame.contentWindow[fieldId + '_options'],
          classicFrame.contentWindow['inpt_' + fieldId + '_options']
        );
      }
    } catch (_frameErr) {}

    windowOptionsArrays.forEach(function (arr) {
      if (Array.isArray(arr) && arr.length) {
        if (Array.isArray(arr[0])) {
          for (var r = 0; r < arr.length; r++) {
            var row = arr[r];
            if (Array.isArray(row) && row.length >= 2) {
              var rv = serialize(row[0]).trim();
              var rt = serialize(row[1]).trim();
              if (rv || rt) options.push({ value: rv, text: rt || rv });
            }
          }
        } else if (typeof arr[0] === 'object' && arr[0] !== null) {
          addFieldHelpOptions(options, arr);
        } else {
          var start = arr.length % 2 !== 0 ? 1 : 0;
          for (var i = start; i < arr.length - 1; i += 2) {
            if (arr[i] !== undefined && arr[i + 1] !== undefined) {
              var v = serialize(arr[i]).trim();
              var t = serialize(arr[i + 1]).trim();
              if (v || t) options.push({ value: v, text: t || v });
            }
          }
        }
      }
    });

    if (options.length === 0 && document.scripts) {
      try {
        for (var sIdx = 0; sIdx < document.scripts.length && options.length < 500; sIdx++) {
          var scriptElem = document.scripts[sIdx];
          var scriptText = scriptElem && scriptElem.textContent;
          if (scriptText && (scriptText.indexOf(fieldId) !== -1 || scriptText.indexOf('inpt_' + fieldId) !== -1)) {
            parseScriptOptionsInto(options, scriptText, fieldId);
          }
        }
      } catch (_scriptErr) {}
    }

    return dedupeFieldHelpOptions(options);
  }

  async function getFieldHelpCurrentRecord() {
    // Only this document's module loader may establish a field capability.
    // Generic module recovery can load Edit/other pages in hidden frames; their
    // currentRecord is not evidence for the visible VIEW field being inspected.
    if (typeof window.require !== 'function') return null;
    if (typeof window.require.defined === 'function' && !window.require.defined('N/currentRecord')) {
      return null;
    }
    var currentWindowRequire = window.require;
    try {
      var currentRecordModule = await new Promise(function (resolve) {
        var settled = false;
        var t = setTimeout(function () {
          if (!settled) { settled = true; resolve(null); }
        }, 600);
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
      return currentRecordModule && typeof currentRecordModule.get === 'function' ? currentRecordModule.get() : null;
    } catch (_error) {
      return null;
    }
  }

  function readFieldHelpFlag(field, currentField, propertyName, methodName) {
    return safeCall(function () {
      if (field && typeof field[methodName] === 'function') return Boolean(field[methodName]());
      if (field && typeof field[propertyName] !== 'undefined') return Boolean(field[propertyName]);
      if (currentField && typeof currentField[methodName] === 'function') return Boolean(currentField[methodName]());
      if (currentField && typeof currentField[propertyName] !== 'undefined') return Boolean(currentField[propertyName]);
      return undefined;
    }, undefined);
  }

  var _fieldHelpLoadedRecordCache = null;
  var _fieldHelpLoadedRecordKey = '';

  async function loadRecordForFieldHelp(recType, recId) {
    if (!recType) return null;
    var key = String(recType).toLowerCase() + ':' + (recId ? String(recId) : 'new');
    if (_fieldHelpLoadedRecordKey === key && _fieldHelpLoadedRecordCache) {
      return _fieldHelpLoadedRecordCache;
    }
    _fieldHelpLoadedRecordKey = key;
    _fieldHelpLoadedRecordCache = null;

    if (typeof window.require === 'function') {
      if (typeof window.require.defined === 'function' && !window.require.defined('N/record')) {
        return null;
      }
      try {
        var recordModule = await new Promise(function (resolve) {
          var settled = false;
          var t = setTimeout(function () {
            if (!settled) { settled = true; resolve(null); }
          }, 800);
          try {
            window.require(['N/record'], function (mod) {
              if (!settled) { settled = true; clearTimeout(t); resolve(mod); }
            }, function () {
              if (!settled) { settled = true; clearTimeout(t); resolve(null); }
            });
          } catch (_reqErr) {
            if (!settled) { settled = true; clearTimeout(t); resolve(null); }
          }
        });

        if (recordModule) {
          var rec = null;
          if (recId && /^[1-9]\d*$/.test(String(recId))) {
            try {
              rec = typeof recordModule.load.promise === 'function'
                ? await recordModule.load.promise({ type: recType, id: recId, isDynamic: true })
                : recordModule.load({ type: recType, id: recId, isDynamic: true });
            } catch (_dErr) {
              try {
                rec = typeof recordModule.load.promise === 'function'
                  ? await recordModule.load.promise({ type: recType, id: recId, isDynamic: false })
                  : recordModule.load({ type: recType, id: recId, isDynamic: false });
              } catch (_lErr) {}
            }
          } else if (!recId && typeof recordModule.create === 'function') {
            try {
              rec = typeof recordModule.create.promise === 'function'
                ? await recordModule.create.promise({ type: recType, isDynamic: true })
                : recordModule.create({ type: recType, isDynamic: true });
            } catch (_dErr) {
              try {
                rec = typeof recordModule.create.promise === 'function'
                  ? await recordModule.create.promise({ type: recType, isDynamic: false })
                  : recordModule.create({ type: recType, isDynamic: false });
              } catch (_cErr) {}
            }
          }
          if (rec) {
            _fieldHelpLoadedRecordCache = rec;
            return rec;
          }
        }
      } catch (_e) {}
    }

    if (typeof nlapiLoadRecord === 'function' && recId && /^[1-9]\d*$/.test(String(recId))) {
      try {
        var ss1Rec = nlapiLoadRecord(recType, recId);
        if (ss1Rec) {
          _fieldHelpLoadedRecordCache = ss1Rec;
          return ss1Rec;
        }
      } catch (_ss1Err) {}
    }
    return null;
  }

  async function readFieldHelpSnapshot(payload) {
    var initialHref = location.href;
    var fieldId = String(payload && payload.fieldId ? payload.fieldId : '').trim();
    if (!fieldId) throw new Error('Field ID is required.');
    var sublistId = payload && payload.sublistId ? String(payload.sublistId).trim() : undefined;
    var lineIndex = payload && typeof payload.lineIndex === 'number'
      ? payload.lineIndex
      : (payload && payload.lineIndex !== undefined && payload.lineIndex !== null && !isNaN(Number(payload.lineIndex)))
        ? Number(payload.lineIndex)
        : undefined;

    var record = await getFieldHelpCurrentRecord();
    if (location.href !== initialHref) throw new Error('Field Help target changed during runtime lookup.');

    var resolvedRecordType = payload && payload.recordType ? String(payload.recordType).trim() : '';
    if (!resolvedRecordType && typeof nlapiGetRecordType === 'function') {
      resolvedRecordType = safeCall(function () { return nlapiGetRecordType(); }, '');
    }
    if (!resolvedRecordType && record && record.type) {
      resolvedRecordType = String(record.type);
    }
    if (!resolvedRecordType) {
      try {
        var urlParams = new URL(location.href).searchParams;
        resolvedRecordType = urlParams.get('rectype') || '';
      } catch (_e) {}
    }

    var resolvedRecordId = payload && payload.recordId ? String(payload.recordId).trim() : '';
    if (!resolvedRecordId && typeof nlapiGetRecordId === 'function') {
      resolvedRecordId = safeCall(function () { return nlapiGetRecordId(); }, '');
    }
    if (!resolvedRecordId && record && record.id) {
      resolvedRecordId = String(record.id);
    }
    if (!resolvedRecordId) {
      try {
        var urlParams2 = new URL(location.href).searchParams;
        resolvedRecordId = urlParams2.get('id') || '';
      } catch (_e) {}
    }

    var field = null;
    var currentField = null;
    var value = '';
    var text = '';

    if (sublistId) {
      value = safeCall(function () {
        if (lineIndex !== undefined && typeof nlapiGetLineItemValue === 'function') {
          return serialize(nlapiGetLineItemValue(sublistId, fieldId, lineIndex + 1));
        }
        if (typeof nlapiGetCurrentLineItemValue === 'function') {
          return serialize(nlapiGetCurrentLineItemValue(sublistId, fieldId));
        }
        return '';
      }, '');
      text = safeCall(function () {
        if (lineIndex !== undefined && typeof nlapiGetLineItemText === 'function') {
          return serialize(nlapiGetLineItemText(sublistId, fieldId, lineIndex + 1));
        }
        if (typeof nlapiGetCurrentLineItemText === 'function') {
          return serialize(nlapiGetCurrentLineItemText(sublistId, fieldId));
        }
        return '';
      }, '');

      if (!value && record) {
        value = safeCall(function () {
          if (lineIndex !== undefined && typeof record.getSublistValue === 'function') {
            var val = record.getSublistValue({ sublistId: sublistId, fieldId: fieldId, line: lineIndex });
            if (Array.isArray(val)) return val.join(',');
            return serialize(val);
          }
          if (typeof record.getCurrentSublistValue === 'function') {
            var curVal = record.getCurrentSublistValue({ sublistId: sublistId, fieldId: fieldId });
            if (Array.isArray(curVal)) return curVal.join(',');
            return serialize(curVal);
          }
          return '';
        }, '');
      }
      if (!text && record) {
        text = safeCall(function () {
          if (lineIndex !== undefined && typeof record.getSublistText === 'function') {
            var txt = record.getSublistText({ sublistId: sublistId, fieldId: fieldId, line: lineIndex });
            if (Array.isArray(txt)) return txt.join(', ');
            return serialize(txt);
          }
          if (typeof record.getCurrentSublistText === 'function') {
            var curTxt = record.getCurrentSublistText({ sublistId: sublistId, fieldId: fieldId });
            if (Array.isArray(curTxt)) return curTxt.join(', ');
            return serialize(curTxt);
          }
          return '';
        }, '');
      }

      currentField = record
        ? safeCall(function () {
            if (lineIndex !== undefined && typeof record.getSublistField === 'function') {
              return record.getSublistField({ sublistId: sublistId, fieldId: fieldId, line: lineIndex });
            }
            if (typeof record.getCurrentSublistField === 'function') {
              return record.getCurrentSublistField({ sublistId: sublistId, fieldId: fieldId });
            }
            return null;
          }, null)
        : null;

      if (!value) {
        var sublistRow = lineIndex !== undefined
          ? document.querySelector('tr#' + escapeCssIdentifier(sublistId + '_row_' + (lineIndex + 1)) + ', tr#' + escapeCssIdentifier(sublistId + 'row' + (lineIndex + 1)))
          : null;
        var sublistElem = (sublistRow && sublistRow.querySelector('#' + escapeCssIdentifier(fieldId) + ', [name="' + escapeCssAttribute(fieldId) + '"], [data-field-name="' + escapeCssAttribute(fieldId) + '"]'))
          || document.querySelector(
            [
              lineIndex !== undefined ? '#' + escapeCssIdentifier(sublistId + '_' + fieldId + '_' + (lineIndex + 1)) : null,
              lineIndex !== undefined ? '[name="' + escapeCssAttribute(sublistId + '_' + fieldId + '_' + (lineIndex + 1)) + '"]' : null,
              lineIndex !== undefined ? '#' + escapeCssIdentifier(fieldId + (lineIndex + 1)) : null,
              '#' + escapeCssIdentifier(sublistId + '_' + fieldId),
              '[name="' + escapeCssAttribute(sublistId + '_' + fieldId) + '"]',
            ].filter(Boolean).join(',')
          );
        if (sublistElem && 'value' in sublistElem && sublistElem.value) {
          value = serialize(sublistElem.value).trim();
        } else if (sublistElem && sublistElem.textContent) {
          value = serialize(sublistElem.textContent).trim();
        }
      }
      if (!text && value) {
        text = value;
      }
    } else {
      field = safeCall(function () {
        return typeof nlapiGetField === 'function' ? nlapiGetField(fieldId) : null;
      }, null);
      currentField = record
        ? safeCall(function () {
            return record.getField({ fieldId: fieldId });
          }, null)
        : null;

      value = safeCall(function () {
        if (typeof nlapiGetFieldValues === 'function') {
          var vals = nlapiGetFieldValues(fieldId);
          if (vals && vals.length) return vals.join(',');
        }
        return typeof nlapiGetFieldValue === 'function' ? serialize(nlapiGetFieldValue(fieldId)) : '';
      }, '');
      text = safeCall(function () {
        if (typeof nlapiGetFieldTexts === 'function') {
          var txts = nlapiGetFieldTexts(fieldId);
          if (txts && txts.length) return txts.join(', ');
        }
        return typeof nlapiGetFieldText === 'function' ? serialize(nlapiGetFieldText(fieldId)) : '';
      }, '');

      if (!value && record) {
        value = safeCall(function () {
          var val = record.getValue({ fieldId: fieldId });
          if (Array.isArray(val)) return val.join(',');
          return serialize(val);
        }, '');
      }
      if (!text && record) {
        text = safeCall(function () {
          var txt = record.getText({ fieldId: fieldId });
          if (Array.isArray(txt)) return txt.join(', ');
          return serialize(txt);
        }, '');
      }
      if (!value) {
        value = readFieldHelpDomValue(fieldId);
      }
      if (!text || isFieldHelpDropdownChromeText(text)) {
        text = readFieldHelpDomText(fieldId) || (isFieldHelpDropdownChromeText(text) ? '' : text);
      }
    }

    var options = readFieldHelpDomOptions(fieldId);
    addFieldHelpOptions(
      options,
      safeCall(function () {
        if (!field || typeof field.getSelectOptions !== 'function') return [];
        try {
          var ss1Opts = field.getSelectOptions();
          if (Array.isArray(ss1Opts) && ss1Opts.length) return ss1Opts;
        } catch (_e0) {}
        try {
          var ss1OptsContains = field.getSelectOptions('', 'contains');
          if (Array.isArray(ss1OptsContains) && ss1OptsContains.length) return ss1OptsContains;
        } catch (_e1) {}
        return [];
      }, []),
    );
    addFieldHelpOptions(
      options,
      safeCall(function () {
        if (!currentField || typeof currentField.getSelectOptions !== 'function') return [];
        try {
          var ss2OptsEmpty = currentField.getSelectOptions();
          if (Array.isArray(ss2OptsEmpty) && ss2OptsEmpty.length) return ss2OptsEmpty;
        } catch (_e0) {}
        try {
          var ss2OptsFilterText = currentField.getSelectOptions({ filterText: '' });
          if (Array.isArray(ss2OptsFilterText) && ss2OptsFilterText.length) return ss2OptsFilterText;
        } catch (_e1) {}
        try {
          var ss2Opts = currentField.getSelectOptions({ filter: '', operator: 'contains' });
          if (Array.isArray(ss2Opts) && ss2Opts.length) return ss2Opts;
        } catch (_e2) {}
        return [];
      }, []),
    );

    if (options.length <= 1 && resolvedRecordType && !record && typeof nlapiGetFieldValue !== 'function' && !canSetFieldHelpDomValue(fieldId)) {
      var loadedRecord = await loadRecordForFieldHelp(resolvedRecordType, resolvedRecordId);
      if (location.href !== initialHref) throw new Error('Field Help target changed during record load.');
      if (loadedRecord) {
        if (sublistId) {
          safeCall(function () {
            var subFld = typeof loadedRecord.getSublistField === 'function'
              ? loadedRecord.getSublistField({ sublistId: sublistId, fieldId: fieldId, line: lineIndex !== undefined ? lineIndex : 0 })
              : (typeof loadedRecord.getCurrentSublistField === 'function'
                ? loadedRecord.getCurrentSublistField({ sublistId: sublistId, fieldId: fieldId })
                : null);
            if (subFld && typeof subFld.getSelectOptions === 'function') {
              var sOpts = subFld.getSelectOptions();
              if (Array.isArray(sOpts) && sOpts.length) addFieldHelpOptions(options, sOpts);
              if (options.length <= 1) {
                try {
                  var sOptsC = subFld.getSelectOptions({ filter: '', operator: 'contains' });
                  if (Array.isArray(sOptsC) && sOptsC.length) addFieldHelpOptions(options, sOptsC);
                } catch (_cErr) {}
              }
            }
          }, null);
        } else {
          safeCall(function () {
            var fld = null;
            if (typeof loadedRecord.getField === 'function') {
              try { fld = loadedRecord.getField({ fieldId: fieldId }); } catch (_fErr) {}
              if (!fld) {
                try { fld = loadedRecord.getField(fieldId); } catch (_fErr2) {}
              }
            }
            if (fld && typeof fld.getSelectOptions === 'function') {
              var fOpts = fld.getSelectOptions();
              if (Array.isArray(fOpts) && fOpts.length) addFieldHelpOptions(options, fOpts);
              if (options.length <= 1) {
                try {
                  var fOptsC = fld.getSelectOptions({ filter: '', operator: 'contains' });
                  if (Array.isArray(fOptsC) && fOptsC.length) addFieldHelpOptions(options, fOptsC);
                } catch (_cErr) {}
                try {
                  var fOptsEmpty = fld.getSelectOptions({ filterText: '' });
                  if (Array.isArray(fOptsEmpty) && fOptsEmpty.length) addFieldHelpOptions(options, fOptsEmpty);
                } catch (_emptyErr) {}
              }
            }
          }, null);
        }
        if (!value && !sublistId) {
          value = safeCall(function () {
            if (typeof loadedRecord.getValue === 'function') return serialize(loadedRecord.getValue({ fieldId: fieldId }));
            if (typeof loadedRecord.getFieldValue === 'function') return serialize(loadedRecord.getFieldValue(fieldId));
            return '';
          }, '');
        }
        if ((!text || isFieldHelpDropdownChromeText(text)) && !sublistId) {
          text = safeCall(function () {
            if (typeof loadedRecord.getText === 'function') return serialize(loadedRecord.getText({ fieldId: fieldId }));
            if (typeof loadedRecord.getFieldText === 'function') return serialize(loadedRecord.getFieldText(fieldId));
            return '';
          }, '');
        }
      }
    }

    var canSetValue = Boolean(
      (!sublistId && (typeof nlapiSetFieldValue === 'function' || (record && typeof record.setValue === 'function') || canSetFieldHelpDomValue(fieldId))) ||
      (sublistId && (typeof nlapiSetLineItemValue === 'function' || typeof nlapiSetCurrentLineItemValue === 'function' || (record && (typeof record.setSublistValue === 'function' || typeof record.setCurrentSublistValue === 'function'))))
    );
    var clientScripts = [];
    try {
      var nsWin = window;
      var csList = (nsWin.NS && nsWin.NS.form && nsWin.NS.form.clientScripts) || [];
      if (Array.isArray(csList)) {
        for (var i = 0; i < csList.length && clientScripts.length < 50; i++) {
          var cs = csList[i];
          if (!cs || typeof cs !== 'object') continue;
          var csEvents = [];
          if (Array.isArray(cs.events)) {
            csEvents = cs.events.map(serialize);
          } else if (cs.functions && typeof cs.functions === 'object') {
            csEvents = Object.keys(cs.functions);
          }
          clientScripts.push({
            id: serialize(cs.scriptId || cs.id || ('cs_' + (i + 1))),
            name: serialize(cs.name || cs.scriptId || ('Client Script ' + (i + 1))),
            status: serialize(cs.status || 'Released'),
            version: serialize(cs.version || '2.x'),
            events: csEvents.slice(0, 50).map(function (e) { return serialize(e).slice(0, 128); }),
          });
        }
      }
      var csSingle = (nsWin.NS && nsWin.NS.form && nsWin.NS.form.clientScript) || nsWin.clientScript;
      if (csSingle && typeof csSingle === 'object') {
        var fns = [];
        for (var csKey in csSingle) {
          if (typeof csSingle[csKey] === 'function' || typeof csSingle[csKey] === 'string') {
            fns.push(csKey);
          }
        }
        if (fns.length > 0) {
          clientScripts.push({
            id: 'form_client_script',
            name: 'Form Client Script',
            status: 'Released',
            version: '1.0/2.x',
            events: fns.slice(0, 50).map(function (f) { return serialize(f).slice(0, 128); }),
          });
        }
      }
    } catch (_csErr) {}

    var hasDomInput = canSetFieldHelpDomValue(fieldId);
    return {
      canSetDisabled: !sublistId && (
        typeof nlapiSetFieldDisabled === 'function' ||
        Boolean(record && typeof record.getField === 'function') ||
        hasDomInput
      ),
      canSetMandatory: !sublistId && (
        typeof nlapiSetFieldMandatory === 'function' ||
        Boolean(record && typeof record.getField === 'function') ||
        hasDomInput
      ),
      canSetValue: canSetValue,
      clientScripts: clientScripts,
      disabled: readFieldHelpFlag(field, currentField, 'disabled', 'isDisabled'),
      fieldId: fieldId,
      lineIndex: lineIndex,
      options: dedupeFieldHelpOptions(options),
      recordId: safeCall(function () {
        return resolvedRecordId || (typeof nlapiGetRecordId === 'function' ? serialize(nlapiGetRecordId()) : serialize(record && record.id));
      }, ''),
      recordType: safeCall(function () {
        return resolvedRecordType || (typeof nlapiGetRecordType === 'function' ? serialize(nlapiGetRecordType()) : serialize(record && record.type));
      }, ''),
      required: readFieldHelpFlag(field, currentField, 'required', 'isMandatory'),
      sublistId: sublistId,
      text: serialize(text).slice(0, 100000),
      value: serialize(value).slice(0, 100000),
    };
  }

  async function readFieldHelpAuditHistory(payload) {
    var recordId = payload && payload.recordId;
    var sanitizedRecordId = String(recordId || '').replace(/[^0-9]/g, '');
    if (!sanitizedRecordId) {
      sanitizedRecordId = safeCall(function () {
        var id = typeof nlapiGetRecordId === 'function' ? nlapiGetRecordId() : '';
        if (!id) {
          try {
            var urlObj = new URL(location.href);
            id = urlObj.searchParams.get('id') || '';
          } catch (_u) {}
        }
        if (!id) {
          var idElem = document.querySelector('input[name="id"], input#id');
          if (idElem && idElem.value) id = idElem.value;
        }
        if (!id && typeof window.require === 'function') {
          try {
            var cr = window.require('N/currentRecord');
            if (cr && typeof cr.get === 'function') {
              var rec = cr.get();
              if (rec && rec.id) id = rec.id;
            }
          } catch (_cr) {}
        }
        return String(id || '').replace(/[^0-9]/g, '');
      }, '');
    }
    if (!sanitizedRecordId) return [];

    var results = [];
    if (typeof nlapiSearchRecord === 'function') {
      try {
        var filters = [
          new nlobjSearchFilter('recordid', null, 'equalto', sanitizedRecordId),
        ];
        var columns = [
          new nlobjSearchColumn('date').setSort(true),
          new nlobjSearchColumn('name'),
          new nlobjSearchColumn('role'),
          new nlobjSearchColumn('field'),
          new nlobjSearchColumn('oldvalue'),
          new nlobjSearchColumn('newvalue'),
        ];
        var searchResults = nlapiSearchRecord('systemnote', null, filters, columns);
        if (Array.isArray(searchResults)) {
          for (var i = 0; i < searchResults.length && results.length < 100; i++) {
            var row = searchResults[i];
            results.push({
              date: serialize(row.getValue('date')).slice(0, 256),
              name: serialize(row.getText('name') || row.getValue('name')).slice(0, 256),
              role: serialize(row.getText('role') || row.getValue('role')).slice(0, 256),
              fieldname: serialize(row.getText('field') || row.getValue('field')).slice(0, 256),
              oldvalue: serialize(row.getValue('oldvalue')).slice(0, 4000),
              newvalue: serialize(row.getValue('newvalue')).slice(0, 4000),
            });
          }
          if (results.length > 0) return results;
        }
      } catch (_e) {}
    }

    try {
      var searchMod = null;
      if (typeof window.require === 'function' && (typeof window.require.defined !== 'function' || window.require.defined('N/search'))) {
        searchMod = await new Promise(function (resolve) {
          var settled = false;
          var t = setTimeout(function () {
            if (!settled) { settled = true; resolve(null); }
          }, 800);
          try {
            window.require(['N/search'], function (mod) {
              if (!settled) { settled = true; clearTimeout(t); resolve(mod); }
            }, function () {
              if (!settled) { settled = true; clearTimeout(t); resolve(null); }
            });
          } catch (_reqErr) {
            if (!settled) { settled = true; clearTimeout(t); resolve(null); }
          }
        });
      }
      if (searchMod && typeof searchMod.create === 'function') {
        var s = searchMod.create({
          type: 'systemnote',
          filters: [['recordid', 'equalto', sanitizedRecordId]],
          columns: ['date', 'name', 'role', 'field', 'oldvalue', 'newvalue'],
        });
        var paged = s.run().getRange({ start: 0, end: 100 });
        if (Array.isArray(paged)) {
          for (var j = 0; j < paged.length && results.length < 100; j++) {
            var res = paged[j];
            results.push({
              date: serialize(res.getValue({ name: 'date' }) || res.getValue('date')).slice(0, 256),
              name: serialize(res.getText({ name: 'name' }) || res.getValue({ name: 'name' }) || (typeof res.getText === 'function' && res.getText('name')) || (typeof res.getValue === 'function' && res.getValue('name'))).slice(0, 256),
              role: serialize(res.getText({ name: 'role' }) || res.getValue({ name: 'role' }) || (typeof res.getText === 'function' && res.getText('role')) || (typeof res.getValue === 'function' && res.getValue('role'))).slice(0, 256),
              fieldname: serialize(res.getText({ name: 'field' }) || res.getValue({ name: 'field' }) || (typeof res.getText === 'function' && res.getText('field')) || (typeof res.getValue === 'function' && res.getValue('field'))).slice(0, 256),
              oldvalue: serialize(res.getValue({ name: 'oldvalue' }) || res.getValue('oldvalue')).slice(0, 4000),
              newvalue: serialize(res.getValue({ name: 'newvalue' }) || res.getValue('newvalue')).slice(0, 4000),
            });
          }
        }
      }
    } catch (_e2) {}

    return results;
  }

  function getRecordType(currentRecordModule) {
    var fromLegacy = safeCall(function () {
      return typeof nlapiGetRecordType === 'function' ? nlapiGetRecordType() : '';
    }, '');
    if (fromLegacy) return fromLegacy;

    var fromCurrent = safeCall(function () {
      return currentRecordModule.get().type;
    }, '');
    if (fromCurrent) return fromCurrent;

    if (location.pathname.indexOf('/account.nl') >= 0) return 'account';
    return '';
  }

  function getRecordId(currentRecordModule) {
    var fromLegacy = safeCall(function () {
      return typeof nlapiGetRecordId === 'function' ? nlapiGetRecordId() : '';
    }, '');
    if (fromLegacy) return fromLegacy;

    return safeCall(function () {
      return currentRecordModule.get().id;
    }, '');
  }

  function readSearchValue(result, column) {
    return serialize(safeCall(function () {
      return result.getValue(column);
    }, ''));
  }

  function readSearchText(result, column) {
    return serialize(safeCall(function () {
      return result.getText(column);
    }, ''));
  }

  async function readRecordScriptWorkflowSummary() {
    var initialHref = location.href;
    var targetUrl;
    try { targetUrl = new URL(initialHref); } catch (_error) { throw new Error('Record scripts and workflows could not parse the current URL.'); }
    var nextRecordPathMatch = targetUrl.pathname.match(/^\/next\/[a-z0-9-]+\/([1-9]\d*)\/?$/i);
    var targetRecordId = targetUrl.searchParams.get('id') || (nextRecordPathMatch ? nextRecordPathMatch[1] : '');
    var blockedText = (document.body && document.body.innerText
      ? document.body.innerText
      : document.body && document.body.textContent ? document.body.textContent : '')
      .slice(0, 40000)
      .toLowerCase();
    if (
      targetUrl.protocol !== 'https:'
      || !/(^|\.)netsuite(?:-staging)?\.com$/i.test(targetUrl.hostname)
      || targetUrl.username
      || targetUrl.password
      || targetUrl.port
      || (!/^\/app\//i.test(targetUrl.pathname) && !/^\/next\//i.test(targetUrl.pathname))
      || (!/\.nl$/i.test(targetUrl.pathname) && !/^\/next\/[a-z0-9-]+(?:\/[1-9]\d*)?\/?$/i.test(targetUrl.pathname))
      || /^\/app\/center\//i.test(targetUrl.pathname)
      || /(?:^|\/)(?:search|searchresults|savedsearchresults|reportrunner|report|workflow(?:manager|list|desktop|wizard)?|script|scriptdeployment|scriptnotearchive|savedsearchlist)\.nl$/i.test(targetUrl.pathname)
      || /^(?:notice|netsuite login)$/i.test(String(document.title || '').trim())
      || document.querySelector('input[type="password"]')
      || /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(blockedText)
    ) {
      throw new Error('Record scripts and workflows require an authenticated NetSuite record page.');
    }

    function boundedSearchText(value, limit) {
      return serialize(value).trim().replace(/\s+/g, ' ').slice(0, limit || 2000);
    }

    var isNextRecord = /^\/next\//i.test(new URL(initialHref).pathname);
    var modules;
    var search;
    var recordType;
    var recordId;
    if (isNextRecord && targetRecordId) {
      var identityResponse = await fetchRecordObjectXml(false, initialHref);
      var identityXml = new DOMParser().parseFromString(identityResponse.text, 'application/xml');
      if (identityXml.querySelector('parsererror')) {
        throw new Error('Record scripts and workflows could not parse the correlated record identity.');
      }
      var identityRecord = findRecordObjectRecord(identityXml);
      if (!identityRecord) {
        throw new Error('Record scripts and workflows could not find the correlated record identity.');
      }
      recordType = boundedSearchText(identityRecord.getAttribute('recordType'), 256);
      recordId = boundedSearchText(identityRecord.getAttribute('id'), 64);
      modules = await loadModules(['N/search']);
      search = modules[0];
    } else {
      modules = await loadModules(['N/currentRecord', 'N/search']);
      var currentRecord = modules[0];
      search = modules[1];
      recordType = boundedSearchText(getRecordType(currentRecord), 256);
      recordId = boundedSearchText(getRecordId(currentRecord), 64);
    }
    if (location.href !== initialHref) throw new Error('Record scripts and workflows target changed before lookup.');
    if (targetRecordId && recordId && recordId !== targetRecordId) {
      throw new Error('Record scripts and workflows record identity mismatch.');
    }
    if (!recordType) {
      throw new Error('No current record type was available for this record page.');
    }

    var upperRecordType = String(recordType).toUpperCase();
    var nativeGroups = {
      userEventScripts: [], clientScripts: [], customForms: [], workflows: [],
      serverScriptsLocalized: [], clientScriptsLocalized: [],
    };
    var nativeWarnings = {};
    var groupLabels = {
      userEventScripts: 'User Event Scripts', clientScripts: 'Client Scripts', customForms: 'Custom Forms', workflows: 'Workflows',
      serverScriptsLocalized: 'Server Scripts Localized', clientScriptsLocalized: 'Client Scripts Localized',
    };
    function textOf(element) { return boundedSearchText(element && (element.textContent || element.innerText), 2000); }
    function normalizedNativeHeader(value) {
      return String(value || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    }
    function nativeCellValue(cell, header) {
      if (!cell) return '';
      var normalizedHeader = normalizedNativeHeader(header);
      if (/^status$/i.test(normalizedHeader)) {
        var statusInput = cell.querySelector('input[type="text"][title], input[type="text"][value], input[type="hidden"][name^="status"]');
        if (statusInput) return boundedSearchText(statusInput.getAttribute('title') || statusInput.getAttribute('value'), 2000);
      }
      if (/^deployed$/i.test(normalizedHeader)) {
        var deploymentCheckbox = cell.querySelector('input[type="checkbox"]');
        if (deploymentCheckbox) return deploymentCheckbox.hasAttribute('checked') ? 'Deployed' : 'Not deployed';
      }
      var cleanCell = cell.cloneNode(true);
      Array.prototype.slice.call(cleanCell.querySelectorAll('script,style,noscript')).forEach(function (node) { node.remove(); });
      if (/^options$/i.test(normalizedHeader)) {
        Array.prototype.slice.call(cleanCell.querySelectorAll('input,select,textarea,button')).forEach(function (node) { node.remove(); });
        Array.prototype.slice.call(cleanCell.querySelectorAll('br')).forEach(function (node) { node.replaceWith('\n'); });
        return String(cleanCell.textContent || cleanCell.innerText || '')
          .replace(/\u00a0/g, ' ')
          .split(/\r?\n/)
          .map(function (line) { return line.replace(/\s+/g, ' ').trim(); })
          .filter(Boolean)
          .join('\n')
          .slice(0, 2000);
      }
      return boundedSearchText((cleanCell.textContent || cleanCell.innerText || '').replace(/\u00a0/g, ' '), 2000);
    }
    function captureNativeTable(table, groupId, replaceRows) {
      if (replaceRows) nativeGroups[groupId] = [];
      if (!table) { nativeWarnings[groupId] = 'Native table was not available.'; return; }
      var headerRow = table.querySelector('thead tr') || table.querySelector('tr');
      var headers = headerRow ? Array.prototype.slice.call(headerRow.querySelectorAll(':scope > th, :scope > td')).map(function (cell) { return normalizedNativeHeader(textOf(cell)); }) : [];
      var bodyRows = Array.prototype.slice.call(table.querySelectorAll('tbody tr'));
      if (!bodyRows.length) bodyRows = Array.prototype.slice.call(table.querySelectorAll('tr')).slice(1);
      var captured = 0;
      bodyRows.slice(0, 100).forEach(function (tr) {
        var cells = Array.prototype.slice.call(tr.querySelectorAll(':scope > td'));
        if (!cells.length) return;
        var values = cells.map(function (cell, cellIndex) { return nativeCellValue(cell, headers[cellIndex]); });
        var detail = {};
        headers.forEach(function (header, cellIndex) { if (header && values[cellIndex]) detail[header] = values[cellIndex]; });
        var nameHeader = groupId === 'customForms' ? 'Form' : groupId === 'workflows' ? 'Workflow' : 'Script';
        var nameCell = headers.indexOf(nameHeader);
        var name = nameCell >= 0 ? values[nameCell] : values[1] || values[0];
        if (!name || /^(?:loading\b|select\.\.\.|script|form|workflow|no records to show\.?)$/i.test(name) || /^\(function\s*\(/i.test(name)) return;
        var number = Number(values[0]);
        var link = tr.querySelector('a[href*=".nl"]');
        var href = link ? link.getAttribute('href') : '';
        if (href) { try { href = new URL(href, location.origin).href; } catch (_error) { href = ''; } }
        var countries = detail.Countries ? detail.Countries.split(/\s*,\s*/).filter(Boolean) : [];
        var functions = headers.filter(function (header) { return /function$/i.test(header) && detail[header]; }).map(function (header) { return header + ': ' + detail[header]; });
        nativeGroups[groupId].push({ kind: groupId === 'workflows' ? 'workflow' : groupId === 'customForms' ? 'form' : 'script', sequence: Number.isFinite(number) && number > 0 ? number : captured + 1, name: name, status: detail.Status || '', releaseStatus: detail.Status || '', deployed: /^deployed$/i.test(detail.Deployed || ''), functions: functions, localizationContexts: countries, details: detail, url: href || undefined });
        captured += 1;
      });
      if (bodyRows.length > 100) nativeWarnings[groupId] = 'Native list was truncated at 100 rows.';
    }
    function readDeferredCustomForms(nativeUrl) {
      return new Promise(function (resolve) {
        var frame = document.createElement('iframe');
        var settled = false;
        var activationAttempted = false;
        function finish(message) {
          if (settled) return;
          settled = true;
          clearInterval(pollTimer);
          clearTimeout(timeoutTimer);
          frame.remove();
          if (message) nativeWarnings.customForms = message;
          resolve();
        }
        function inspect() {
          if (settled) return;
          try {
            var frameDocument = frame.contentDocument;
            var table = frameDocument && frameDocument.getElementById('forms_splits');
            if (!table) return;
            var tableText = normalizedNativeHeader(textOf(table));
            if (/^loading$/i.test(tableText) || /\bloading\b/i.test(tableText)) {
              if (!activationAttempted) {
                var frameWindow = frame.contentWindow;
                var nativeForm = frameWindow && frameWindow.NS && frameWindow.NS.form;
                if (nativeForm && typeof nativeForm.isInited === 'function') {
                  if (!nativeForm.isInited()) return;
                } else if (frameDocument.readyState !== 'complete') {
                  return;
                }
                var formsTab = frameDocument.getElementById('formstxt');
                activationAttempted = true;
                if (frameWindow) frameWindow.shownmachine = 'forms';
                if (formsTab && typeof formsTab.click === 'function') formsTab.click();
                else if (frameWindow && typeof frameWindow.ShowmainMachine === 'function') frameWindow.ShowmainMachine('forms');
              }
              return;
            }
            captureNativeTable(table, 'customForms', true);
            finish(nativeGroups.customForms.length ? '' : 'No Custom Forms were returned by the deferred native subtab.');
          } catch (_error) {
            finish('Custom Forms could not be read from the deferred native subtab.');
          }
        }
        frame.hidden = true;
        frame.setAttribute('aria-hidden', 'true');
        frame.setAttribute('title', 'NetSuite Custom Forms read-only loader');
        frame.addEventListener('load', inspect, { once: true });
        var pollTimer = setInterval(inspect, 150);
        var timeoutTimer = setTimeout(function () { finish('Custom Forms did not finish loading from the deferred native subtab.'); }, 12000);
        frame.src = nativeUrl.href;
        (document.body || document.documentElement).appendChild(frame);
      });
    }
    function groupIdForLabel(label) {
      var normalized = String(label || '').toLowerCase().replace(/\s+/g, ' ').trim();
      if (/user event scripts?$/.test(normalized)) return 'userEventScripts';
      if (/^client scripts?$/.test(normalized)) return 'clientScripts';
      if (/^custom forms?$/.test(normalized)) return 'customForms';
      if (/^workflows?$/.test(normalized)) return 'workflows';
      if (/server scripts? localized/.test(normalized)) return 'serverScriptsLocalized';
      if (/client scripts? localized/.test(normalized)) return 'clientScriptsLocalized';
      return '';
    }
    async function readNativeScriptedRecord() {
      var nativeUrl = new URL(location.origin + '/app/common/scripting/scriptedrecord.nl');
      nativeUrl.searchParams.set('id', upperRecordType);
      nativeUrl.searchParams.set('e', 'T');
      var response = await fetch(nativeUrl.href, { credentials: 'same-origin', method: 'GET', redirect: 'error' });
      if (!response.ok) throw new Error('Native scripted record request failed with HTTP ' + response.status);
      var html = await response.text();
      if (html.length > 5000000) throw new Error('Native scripted record response exceeds the size limit.');
      var parsed = new DOMParser().parseFromString(html, 'text/html');
      var tableGroups = {
        server_splits: 'userEventScripts', client_splits: 'clientScripts', forms_splits: 'customForms', workflows_splits: 'workflows',
        serverlocalized_splits: 'serverScriptsLocalized', clientlocalized_splits: 'clientScriptsLocalized',
      };
      var initialFormsTable = parsed.getElementById('forms_splits');
      var customFormsDeferred = initialFormsTable && /\bloading\b/i.test(normalizedNativeHeader(textOf(initialFormsTable)));
      Object.keys(tableGroups).forEach(function (tableId) {
        var table = parsed.getElementById(tableId);
        var groupId = tableGroups[tableId];
        captureNativeTable(table, groupId, false);
      });
      if (!nativeGroups.customForms.length && customFormsDeferred) await readDeferredCustomForms(nativeUrl);
      else if (!nativeGroups.customForms.length && !nativeWarnings.customForms) nativeWarnings.customForms = 'No Custom Forms were returned by the native screen.';
    }
    try { await readNativeScriptedRecord(); } catch (error) { nativeWarnings.native = boundedSearchText(error && error.message ? error.message : String(error), 2000); }
    if (location.href !== initialHref) throw new Error('Record scripts and workflows target changed during native lookup.');
    var workflows = [];
    var scriptDeployments = [];
    var workflowError = '';
    var scriptError = '';
    var workflowsTruncated = false;
    var deploymentsTruncated = false;

    try {
      var workflowName = search.createColumn({ name: 'name' });
      var workflowStatus = search.createColumn({ name: 'releasestatus' });
      var workflowResults = search
        .create({
          type: 'workflow',
          filters: [['subrecordtype', 'anyof', upperRecordType]],
          columns: [workflowName, workflowStatus],
        })
        .run()
        .getRange({ start: 0, end: 101 }) || [];

      workflowsTruncated = workflowResults.length > 100;
      workflowResults = workflowResults.slice(0, 100);

      for (var workflowIndex = 0; workflowIndex < workflowResults.length; workflowIndex += 1) {
        var workflowResult = workflowResults[workflowIndex];
        var workflowId = boundedSearchText(workflowResult.id, 64);
        if (!/^[1-9]\d*$/.test(workflowId)) continue;
        workflows.push({
          id: workflowId,
          name: boundedSearchText(readSearchValue(workflowResult, workflowName), 2000) || workflowId,
          releaseStatus: boundedSearchText(readSearchValue(workflowResult, workflowStatus), 1000),
          url: workflowId
            ? location.origin + '/app/common/workflow/setup/nextgen/workflowdesktop.nl?id=' + encodeURIComponent(workflowId) + '&e=T'
            : '',
        });
      }
    } catch (error) {
      workflowError = boundedSearchText(error && error.message ? error.message : String(error), 2000);
    }

    if (location.href !== initialHref) throw new Error('Record scripts and workflows target changed during workflow lookup.');

    try {
      var scriptName = search.createColumn({ name: 'name', join: 'script' });
      var scriptFile = search.createColumn({ name: 'scriptfile', join: 'script' });
      var scriptId = search.createColumn({ name: 'script' });
      var status = search.createColumn({ name: 'status' });
      var isDeployed = search.createColumn({ name: 'isdeployed' });
      var scriptType = search.createColumn({ name: 'scripttype' });
      var deploymentResults = search
        .create({
          type: 'scriptdeployment',
          filters: [['recordtype', 'anyof', upperRecordType]],
          columns: [scriptName, scriptFile, scriptId, status, isDeployed, scriptType],
        })
        .run()
        .getRange({ start: 0, end: 201 }) || [];

      deploymentsTruncated = deploymentResults.length > 200;
      deploymentResults = deploymentResults.slice(0, 200);

      for (var deploymentIndex = 0; deploymentIndex < deploymentResults.length; deploymentIndex += 1) {
        var deploymentResult = deploymentResults[deploymentIndex];
        var id = boundedSearchText(deploymentResult.id, 64);
        var scriptInternalId = boundedSearchText(readSearchValue(deploymentResult, scriptId), 64);
        if (id && !/^[1-9]\d*$/.test(id)) id = '';
        if (scriptInternalId && !/^[1-9]\d*$/.test(scriptInternalId)) scriptInternalId = '';
        var scriptFileInternalId = boundedSearchText(readSearchValue(deploymentResult, scriptFile), 64);
        scriptDeployments.push({
          id: id || undefined,
          name: boundedSearchText(readSearchValue(deploymentResult, scriptName), 2000) || id || scriptInternalId || 'Deployment',
          scriptFile: boundedSearchText(readSearchText(deploymentResult, scriptFile) || readSearchValue(deploymentResult, scriptFile), 2000),
          scriptFileId: /^[1-9]\d*$/.test(scriptFileInternalId) ? scriptFileInternalId : undefined,
          scriptId: scriptInternalId || undefined,
          status: boundedSearchText(readSearchValue(deploymentResult, status), 1000),
          deployed: boundedSearchText(readSearchValue(deploymentResult, isDeployed), 256),
          type: boundedSearchText(readSearchValue(deploymentResult, scriptType), 1000),
          url: scriptInternalId ? location.origin + '/app/common/scripting/script.nl?id=' + encodeURIComponent(scriptInternalId) : undefined,
        });
      }
    } catch (error) {
      scriptError = boundedSearchText(error && error.message ? error.message : String(error), 2000);
    }

    if (location.href !== initialHref) throw new Error('Record scripts and workflows target changed during deployment lookup.');

    async function fetchBoundedNativeAccess(url) {
      var controller = typeof AbortController === 'function' ? new AbortController() : null;
      var timeoutId = setTimeout(function () { if (controller) controller.abort(); }, 5000);
      var rejectionTimeoutId;
      try {
        return await Promise.race([
          fetch(url, { credentials: 'same-origin', method: 'GET', redirect: 'follow', signal: controller ? controller.signal : undefined }),
          new Promise(function (_resolve, reject) { rejectionTimeoutId = setTimeout(function () { reject(new Error('Native access request timed out.')); }, 5250); }),
        ]);
      } finally {
        clearTimeout(timeoutId);
        clearTimeout(rejectionTimeoutId);
      }
    }

    async function readScriptFileAccess(deployment) {
      var fileId = boundedSearchText(deployment.scriptFileId, 64);
      if (!/^[1-9]\d*$/.test(fileId)) return undefined;
      var viewUrl = location.origin + '/app/common/media/mediaitem.nl?id=' + encodeURIComponent(fileId);
      var access = {
        id: fileId,
        name: boundedSearchText(deployment.scriptFile, 2000) || undefined,
        url: viewUrl,
        viewable: false,
        downloadable: false,
        editable: false,
      };
      try {
        var response = await fetchBoundedNativeAccess(viewUrl);
        if (!response.ok) {
          access.warning = 'File record request failed with HTTP ' + response.status + '.';
          return access;
        }
        if (response.url) {
          var finalUrl = new URL(response.url, location.origin);
          if (finalUrl.origin !== location.origin || !/^\/app\/common\/(?:media|record)\//i.test(finalUrl.pathname)) {
            access.warning = 'File record redirected outside the expected NetSuite page.';
            return access;
          }
        }
        var html = await response.text();
        if (html.length > 2000000) {
          access.warning = 'File record response exceeds the size limit.';
          return access;
        }
        var fileDocument = new DOMParser().parseFromString(html, 'text/html');
        var pageText = normalizedNativeHeader(textOf(fileDocument.body)).slice(0, 50000);
        if (/permission violation|you do not have permission|your session has timed out|page not found/i.test((fileDocument.title || '') + ' ' + pageText)) {
          access.warning = 'File record is unavailable for the current role.';
          return access;
        }
        var mediaField = fileDocument.querySelector('[data-field-sub-type="media"], #media_fs');
        var previewCandidate = mediaField && mediaField.querySelector('a[onclick*="previewMedia"]');
        var downloadCandidate = mediaField && mediaField.querySelector('a[href^="javascript:NS.UI.Util.downloadFile"], a[onclick*="downloadFile"]');
        var editCandidate = mediaField && mediaField.querySelector('a[href*="edittextmediaitem.nl"], [onclick*="edittextmediaitem.nl"]');
        var sanitizeMediaUrl = function (rawValue, download) {
          if (!rawValue) return undefined;
          try {
            var decoded = String(rawValue).replace(/\\\//g, '/').replace(/\\x26/gi, '&').replace(/&amp;/gi, '&');
            var embedded = decoded.match(/(?:https?:\/\/[^'"\s)]+|\/core\/media\/media\.nl\?[^'"\s)]+)/i);
            if (embedded) decoded = embedded[0];
            var parsedMedia = new URL(decoded, location.origin);
            var allowedMediaKeys = ['id', 'c', 'h', 'mv', '_xt', 'fcts', '_xd'];
            var mediaKeys = Array.from(parsedMedia.searchParams.keys());
            if (parsedMedia.origin !== location.origin || parsedMedia.protocol !== 'https:' || parsedMedia.pathname !== '/core/media/media.nl' ||
              parsedMedia.searchParams.get('id') !== fileId || parsedMedia.username || parsedMedia.password || parsedMedia.port || parsedMedia.hash ||
              mediaKeys.some(function (key) { return allowedMediaKeys.indexOf(key) < 0 && key !== 'whence'; }) ||
              !/^[A-Za-z0-9_-]{1,64}$/.test(parsedMedia.searchParams.get('c') || '') ||
              !/^[A-Za-z0-9_-]{16,256}$/.test(parsedMedia.searchParams.get('h') || '') ||
              (parsedMedia.searchParams.has('mv') && !/^[A-Za-z0-9_-]{1,128}$/.test(parsedMedia.searchParams.get('mv') || '')) ||
              (parsedMedia.searchParams.has('_xt') && !/^\.[A-Za-z0-9]{1,16}$/.test(parsedMedia.searchParams.get('_xt') || '')) ||
              (parsedMedia.searchParams.has('fcts') && !/^\d{1,20}$/.test(parsedMedia.searchParams.get('fcts') || '')) ||
              (download ? parsedMedia.searchParams.get('_xd') !== 'T' : parsedMedia.searchParams.has('_xd'))) return undefined;
            var safeMedia = new URL(parsedMedia.origin + parsedMedia.pathname);
            allowedMediaKeys.forEach(function (key) { var value = parsedMedia.searchParams.get(key); if (value !== null) safeMedia.searchParams.set(key, value); });
            return safeMedia.href;
          } catch (_mediaError) { return undefined; }
        };
        var contentCandidate = Array.prototype.slice.call(fileDocument.querySelectorAll('a[href*="/core/media/media.nl"]')).find(function (link) {
          return !/^javascript:/i.test(link.getAttribute('href') || '');
        });
        var contentUrl = previewCandidate && contentCandidate ? sanitizeMediaUrl(contentCandidate.getAttribute('href'), false) : undefined;
        var downloadSource = downloadCandidate && ((downloadCandidate.getAttribute('href') || '') + ' ' + (downloadCandidate.getAttribute('onclick') || ''));
        var downloadUrl = downloadCandidate ? sanitizeMediaUrl(downloadSource, true) : undefined;
        access.contentUrl = contentUrl;
        access.downloadUrl = downloadUrl;
        access.viewable = Boolean(contentUrl);
        access.downloadable = Boolean(downloadUrl);
        var editHref = editCandidate && editCandidate.getAttribute('href');
        if (editCandidate && !/\/(?:edittextmediaitem|mediaitem)\.nl/i.test(editHref || '')) {
          var onclick = editCandidate.getAttribute('onclick') || '';
          var editMatch = onclick.match(/['\"]([^'\"]*\/(?:edittextmediaitem|mediaitem)\.nl[^'\"]*)['\"]/i);
          editHref = editMatch ? editMatch[1] : '';
        }
        if (editHref) {
          try {
            var parsedEdit = new URL(editHref, location.origin);
            var editId = parsedEdit.searchParams.get('id') || '';
            if (parsedEdit.origin === location.origin && /^\/app\/common\/(?:media|record)\/(?:edittextmediaitem|mediaitem)\.nl$/i.test(parsedEdit.pathname) && editId === fileId) {
              var safeEdit = new URL(parsedEdit.origin + parsedEdit.pathname);
              safeEdit.searchParams.set('id', fileId);
              if (/\/edittextmediaitem\.nl$/i.test(parsedEdit.pathname)) {
                safeEdit.searchParams.set('e', 'T');
                safeEdit.searchParams.set('l', 'T');
                safeEdit.searchParams.set('target', 'filesize');
                safeEdit.searchParams.set('syntaxHighlighting', 'T');
              } else if (/\/mediaitem\.nl$/i.test(parsedEdit.pathname) || /^(?:t|true|1)$/i.test(parsedEdit.searchParams.get('e') || '')) {
                safeEdit.searchParams.set('e', 'T');
              }
              access.editUrl = safeEdit.href;
              access.editable = true;
            }
          } catch (_editError) { /* Ignore malformed native edit actions. */ }
        }
        var lockedInput = fileDocument.querySelector('input[name*="locked" i][value="T" i], input[id*="locked" i][value="T" i], [data-locked="true" i]');
        var bundledFolder = Array.prototype.slice.call(fileDocument.querySelectorAll('a[href*="mediaitemfolders.nl"]')).some(function (link) {
          return /^SuiteBundles\s*:\s*Bundle\s+\d+/i.test(normalizedNativeHeader(link.textContent || ''));
        });
        if (lockedInput || /(?:this file|script file|bundle) is locked\b|locked by (?:a )?bundle\b/i.test(pageText) || (bundledFolder && !access.editable)) access.locked = true;
        else if (fileDocument.querySelector('input[name*="locked" i][value="F" i], input[id*="locked" i][value="F" i], [data-locked="false" i]')) access.locked = false;
        return access;
      } catch (error) {
        access.warning = 'File record could not be read: ' + boundedSearchText(error && error.message ? error.message : String(error), 1000);
        return access;
      }
    }

    async function readScriptLock(deployment) {
      var scriptIdForLock = boundedSearchText(deployment.scriptId, 64);
      if (!/^[1-9]\d*$/.test(scriptIdForLock)) return undefined;
      var scriptUrlForLock = location.origin + '/app/common/scripting/script.nl?id=' + encodeURIComponent(scriptIdForLock);
      try {
        var response = await fetchBoundedNativeAccess(scriptUrlForLock);
        if (!response.ok) return { id: scriptIdForLock };
        if (response.url) {
          var finalScriptUrl = new URL(response.url, location.origin);
          if (finalScriptUrl.origin !== location.origin || !/^\/app\/common\/scripting\/script\.nl$/i.test(finalScriptUrl.pathname)) return { id: scriptIdForLock };
        }
        var html = await response.text();
        if (html.length > 2000000) return { id: scriptIdForLock };
        var scriptDocument = new DOMParser().parseFromString(html, 'text/html');
        var scriptText = normalizedNativeHeader(textOf(scriptDocument.body)).slice(0, 50000);
        if (/permission violation|you do not have permission|your session has timed out|page not found/i.test((scriptDocument.title || '') + ' ' + scriptText)) return { id: scriptIdForLock };
        var trueLock = scriptDocument.querySelector('input[name*="locked" i][value="T" i], input[id*="locked" i][value="T" i], [data-locked="true" i]');
        var falseLock = scriptDocument.querySelector('input[name*="locked" i][value="F" i], input[id*="locked" i][value="F" i], [data-locked="false" i]');
        if (trueLock || /(?:this script|script record|bundle) is locked\b|locked by (?:a )?bundle\b/i.test(scriptText)) return { id: scriptIdForLock, locked: true };
        if (falseLock) return { id: scriptIdForLock, locked: false };
        return { id: scriptIdForLock };
      } catch (_error) {
        return { id: scriptIdForLock };
      }
    }

    var fileAccessById = {};
    var scriptLockById = {};
    var uniqueAccessDeployments = [];
    scriptDeployments.forEach(function (deployment) {
      var scriptIdForAccess = deployment.scriptId;
      if (/^[1-9]\d*$/.test(scriptIdForAccess || '') && !Object.prototype.hasOwnProperty.call(scriptLockById, scriptIdForAccess) && uniqueAccessDeployments.length < 16) {
        scriptLockById[scriptIdForAccess] = undefined;
        if (/^[1-9]\d*$/.test(deployment.scriptFileId || '') && !Object.prototype.hasOwnProperty.call(fileAccessById, deployment.scriptFileId)) fileAccessById[deployment.scriptFileId] = null;
        uniqueAccessDeployments.push(deployment);
      }
    });
    for (var accessBatchIndex = 0; accessBatchIndex < uniqueAccessDeployments.length; accessBatchIndex += 4) {
      var accessBatch = uniqueAccessDeployments.slice(accessBatchIndex, accessBatchIndex + 4);
      var accessBatchResults = await Promise.all(accessBatch.map(function (deployment) {
        return Promise.all([
          /^[1-9]\d*$/.test(deployment.scriptFileId || '') ? readScriptFileAccess(deployment) : Promise.resolve(undefined),
          readScriptLock(deployment),
        ]);
      }));
      accessBatchResults.forEach(function (accessResult) {
        var fileAccess = accessResult[0];
        var scriptLock = accessResult[1];
        if (fileAccess) fileAccessById[fileAccess.id] = fileAccess;
        if (scriptLock) scriptLockById[scriptLock.id] = scriptLock.locked;
      });
      if (location.href !== initialHref) throw new Error('Record scripts and workflows target changed during native access lookup.');
    }

    try {
      var deploymentIdsForContext = scriptDeployments.map(function (deployment) { return deployment.id; }).filter(function (id) { return /^[1-9]\d*$/.test(id || ''); }).slice(0, 200);
      if (deploymentIdsForContext.length) {
        var queryModule = (await loadModules(['N/query']))[0];
        var placeholders = deploymentIdsForContext.map(function () { return '?'; }).join(',');
        var contextResults = queryModule.runSuiteQL({
          query: 'SELECT id, executioncontext, localizationcontext FROM scriptdeployment WHERE id IN (' + placeholders + ')',
          params: deploymentIdsForContext,
          customScriptId: 'nsp_record_script_workflow_contexts',
        }).asMappedResults();
        var contextById = {};
        (contextResults || []).forEach(function (item) { contextById[String(item.id)] = item; });
        scriptDeployments.forEach(function (deployment) {
          var context = contextById[String(deployment.id || '')];
          if (context) { deployment.executionContexts = boundedSearchText(context.executioncontext, 2000); deployment.localizationContexts = boundedSearchText(context.localizationcontext, 2000); }
        });
      }
    } catch (error) {
      scriptError = scriptError || 'Deployment contexts unavailable: ' + boundedSearchText(error && error.message ? error.message : String(error), 1200);
    }
    if (location.href !== initialHref) throw new Error('Record scripts and workflows target changed during deployment context lookup.');

    var fallbackScriptRows = scriptDeployments.map(function (deployment, index) {
      return { kind: 'script', sequence: index + 1, name: deployment.name, status: deployment.status, scriptType: deployment.type, deployed: /^(t|true|yes|y|1)$/i.test(deployment.deployed || ''), locked: scriptLockById[deployment.scriptId], id: deployment.scriptId, deploymentId: deployment.id, executionContexts: deployment.executionContexts ? deployment.executionContexts.split(/\s*,\s*/) : [], localizationContexts: deployment.localizationContexts ? deployment.localizationContexts.split(/\s*,\s*/) : [], scriptFile: fileAccessById[deployment.scriptFileId] || undefined, url: deployment.url };
    });
    if (!nativeGroups.workflows.length) nativeGroups.workflows = workflows.map(function (workflow, index) {
      return { kind: 'workflow', sequence: index + 1, name: workflow.name, releaseStatus: workflow.releaseStatus, id: workflow.id, url: workflow.url };
    });
    if (!nativeGroups.userEventScripts.length && fallbackScriptRows.length) nativeGroups.userEventScripts = fallbackScriptRows.filter(function (row) { return /user.?event/i.test(row.scriptType || ''); });
    if (!nativeGroups.clientScripts.length && fallbackScriptRows.length) nativeGroups.clientScripts = fallbackScriptRows.filter(function (row) { return /client/i.test(row.scriptType || '') && !/localized/i.test(row.scriptType || ''); });
    if (!nativeGroups.serverScriptsLocalized.length && fallbackScriptRows.length) nativeGroups.serverScriptsLocalized = fallbackScriptRows.filter(function (row) { return /localized/i.test(row.scriptType || '') && !/client/i.test(row.scriptType || ''); });
    if (!nativeGroups.clientScriptsLocalized.length && fallbackScriptRows.length) nativeGroups.clientScriptsLocalized = fallbackScriptRows.filter(function (row) { return /localized/i.test(row.scriptType || '') && /client/i.test(row.scriptType || ''); });
    var deploymentByScriptId = {};
    scriptDeployments.forEach(function (deployment) { if (deployment.scriptId && !deploymentByScriptId[deployment.scriptId]) deploymentByScriptId[deployment.scriptId] = deployment; });
    Object.keys(nativeGroups).forEach(function (groupId) {
      if (nativeGroups[groupId].length > 100) nativeWarnings[groupId] = 'Script group was truncated at 100 rows.';
      nativeGroups[groupId] = nativeGroups[groupId].slice(0, 100).map(function (row, index) {
        // Fallback deployment positions belong to the combined search, not this group.
        if (row.scriptType !== undefined) row.sequence = index + 1;
        if (row.kind === 'script' && !row.scriptFile && row.url) {
          try {
            var nativeScriptId = new URL(row.url, location.origin).searchParams.get('id') || '';
            var matchedDeployment = deploymentByScriptId[nativeScriptId];
            if (matchedDeployment) {
              row.scriptFile = fileAccessById[matchedDeployment.scriptFileId] || undefined;
              row.locked = scriptLockById[matchedDeployment.scriptId];
            }
          } catch (_rowUrlError) { /* Ignore malformed native row URLs. */ }
        }
        if (row.kind === 'script' && row.scriptFile && row.scriptFile.locked === undefined && row.locked === true) row.scriptFile.locked = true;
        delete row.scriptType;
        return row;
      });
    });
    return {
      schemaVersion: 2,
      record: { type: recordType, id: recordId || undefined, mode: targetUrl.searchParams.get('copy') ? 'copy' : targetUrl.searchParams.get('e') ? 'edit' : recordId ? 'view' : 'create' },
      nativeUrls: {
        editor: location.origin + '/app/common/scripting/scriptedrecord.nl?id=' + encodeURIComponent(upperRecordType) + '&e=T',
        view: recordId ? targetUrl.origin + targetUrl.pathname + '?id=' + encodeURIComponent(recordId) : undefined,
        edit: recordId ? targetUrl.origin + targetUrl.pathname + '?id=' + encodeURIComponent(recordId) + '&e=T' : undefined,
      },
      groups: Object.keys(groupLabels).map(function (groupId) {
        var rows = nativeGroups[groupId] || [];
        return { id: groupId, label: groupLabels[groupId], rows: rows, source: rows.length ? 'native' : (groupId === 'userEventScripts' || groupId === 'clientScripts' ? 'search-fallback' : 'unavailable'), truncated: Boolean(nativeWarnings[groupId]), warnings: nativeWarnings[groupId] ? [nativeWarnings[groupId]] : (nativeWarnings.native ? [nativeWarnings.native] : []) };
      }),
      capture: {
        deploymentLimit: 200,
        deploymentsCaptured: scriptDeployments.length,
        deploymentsTruncated: deploymentsTruncated,
        truncated: workflowsTruncated || deploymentsTruncated,
        workflowLimit: 100,
        workflowsCaptured: workflows.length,
        workflowsTruncated: workflowsTruncated,
      },
      recordId: recordId || undefined,
      recordType: recordType,
      workflows: workflows,
      workflowError: workflowError,
      scriptDeployments: scriptDeployments,
      scriptError: scriptError,
    };
  }

  async function resolveSuiteletContext(payload) {
    var modules = await loadModules(['N/search']);
    var search = modules[0];
    var scriptId = String(payload.scriptId || '').trim();
    var deployId = String(payload.deployId || '').trim();
    var operator = search.Operator || {};

    function createExactFilter(name, value, join) {
      if (typeof search.createFilter === 'function') {
        var options = {
          name: name,
          operator: operator.IS || 'is',
          values: value,
        };
        if (join) options.join = join;
        return search.createFilter(options);
      }
      return join
        ? [join + '.' + name, 'is', value]
        : [name, 'is', value];
    }

    function createInternalIdFilter(value, join) {
      if (typeof search.createFilter === 'function') {
        var options = {
          name: 'internalid',
          operator: operator.ANYOF || 'anyof',
          values: value,
        };
        if (join) options.join = join;
        return search.createFilter(options);
      }
      return join
        ? [join + '.internalid', 'anyof', value]
        : ['internalid', 'anyof', value];
    }

    function firstResultId(type, filters) {
      var rows = search.create({
        type: type,
        filters: filters,
        columns: [],
      }).run().getRange({ start: 0, end: 1 }) || [];
      return rows.length && rows[0] && rows[0].id != null
        ? String(rows[0].id)
        : '';
    }

    var result = {};
    var scriptInternalId = '';
    try {
      scriptInternalId = firstResultId(
        'script',
        [/^[1-9]\d*$/.test(scriptId)
          ? createInternalIdFilter(scriptId)
          : createExactFilter('scriptid', scriptId)],
      );
    } catch (_scriptSearchError) {
      scriptInternalId = '';
    }
    if (scriptInternalId) result.scriptInternalId = scriptInternalId;

    if (deployId) {
      var deploymentInternalId = '';
      try {
        var deploymentFilters = [
          /^[1-9]\d*$/.test(deployId)
            ? createInternalIdFilter(deployId)
            : createExactFilter('scriptid', deployId),
          /^[1-9]\d*$/.test(scriptId)
            ? createInternalIdFilter(scriptId, 'script')
            : createExactFilter('scriptid', scriptId, 'script'),
        ];
        deploymentInternalId = firstResultId('scriptdeployment', deploymentFilters);
      } catch (_deploymentSearchError) {
        deploymentInternalId = '';
      }
      if (deploymentInternalId) result.deploymentInternalId = deploymentInternalId;
    }

    return result;
  }

  function runRefreshSublistMachine(payload) {
    if (typeof window.refreshmachine !== 'function') return false;
    window.refreshmachine(payload.machine);
    return true;
  }

  function runExposeConsoleModules() {
    return ensureSuiteScript2Context().then(function(req) {
      return new Promise(function(resolve, reject) {
        req(['N', 'N/currentRecord', 'N/record'], function(N, currentRecord, record) {
          window.N = N;
          for (var n in N) {
            window[n] = N[n];
          }
          try {
            var current = currentRecord && currentRecord.get ? currentRecord.get() : null;
            var recordId = current && current.id != null ? String(current.id) : '';
            var recordType = current && current.type != null ? String(current.type) : '';
            var actualRecord = current;
            if (
              recordId
              && recordType
              && /^[1-9]\d*$/.test(recordId)
              && /^[a-zA-Z][a-zA-Z0-9_]{0,99}$/.test(recordType)
              && record
              && typeof record.load === 'function'
            ) {
              try {
                actualRecord = record.load({ type: recordType, id: recordId, isDynamic: false });
              } catch (loadError) {
                console.warn('RaccoDeck: current record reload unavailable; exposing N/currentRecord instead.', loadError);
              }
            }
            window.recId = recordId;
            window.recType = recordType;
            window.currentRec = actualRecord;
          } catch (currentRecordError) {
            console.warn('RaccoDeck: current record is unavailable on this page.', currentRecordError);
          }
          console.log('%cRaccoDeck: Modules loaded successfully!', 'color: #10b981; font-weight: bold;');
          console.log('Available as window.N and window[moduleName] (e.g., window.record, window.search)');
          console.log('Current record context is available as window.recType, window.recId, and window.currentRec when NetSuite exposes it.');
          resolve(true);
        }, function (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        });
      });
    });
  }

  function runResetFormSubmitState() {
    if (typeof window.setWindowChanged !== 'undefined') window.setWindowChanged(window, false);
    window.NS_FORM_SUBMITTED = false;
    return true;
  }

  function runGetLineIds(payload) {
    var sublists = payload.sublists || [];
    var result = {};
    if (typeof window.nlapiGetLineItemCount === 'function' && typeof window.nlapiGetLineItemValue === 'function') {
      for (var s = 0; s < sublists.length; s++) {
        var sublist = sublists[s];
        var count = window.nlapiGetLineItemCount(sublist) || 0;
        var keys = [];
        for (var i = 1; i <= count; i++) {
          var key = window.nlapiGetLineItemValue(sublist, 'lineuniquekey', i);
          keys.push(key || 'new');
        }
        result[sublist] = keys;
      }
    }
    return result;
  }

  function isAdvancedPdfTemplateId(value) {
    return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
  }

  function assertAdvancedPdfTemplatePage(templateId) {
    var page = new URL(window.location.href);
    if (
      page.protocol !== 'https:'
      || !/(^|\.)netsuite(?:-staging)?\.com$/i.test(page.hostname)
      || page.username
      || page.password
      || page.port
      || page.pathname !== '/app/common/custom/advancedprint/pdftemplate.nl'
      || page.searchParams.getAll('id').length !== 1
      || page.searchParams.get('id') !== templateId
    ) {
      throw new Error('Advanced PDF editor read target did not match the correlated template page.');
    }
  }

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

  function readAdvancedPdfEditorSnapshot(payload) {
    var templateId = payload.templateId;
    assertAdvancedPdfTemplatePage(templateId);
    var snapshots = [];
    var aceNodes = Array.prototype.slice.call(document.querySelectorAll('.ace_editor'), 0, 8);
    aceNodes.forEach(function (node, index) {
      var editor = node && ((node.env && node.env.editor) || node.aceEditor);
      if (!editor || typeof editor.getValue !== 'function') return;
      var value = editor.getValue();
      if (typeof value !== 'string' || value.length > 1000000) {
        throw new Error('Advanced PDF Ace editor snapshot exceeded the allowed boundary.');
      }
      snapshots.push({
        adapter: 'ace',
        editorInstanceId: advancedPdfEditorInstanceId(node, editor),
        editorKey: 'ace:' + index,
        value: value
      });
    });
    var codeMirrorNodes = Array.prototype.slice.call(document.querySelectorAll('.CodeMirror'), 0, 8);
    codeMirrorNodes.forEach(function (node, index) {
      var editor = node && node.CodeMirror;
      if (!editor || typeof editor.getValue !== 'function') return;
      var value = editor.getValue();
      if (typeof value !== 'string' || value.length > 1000000) {
        throw new Error('Advanced PDF CodeMirror snapshot exceeded the allowed boundary.');
      }
      snapshots.push({
        adapter: 'codemirror',
        editorInstanceId: advancedPdfEditorInstanceId(node, editor),
        editorKey: 'codemirror:' + index,
        value: value
      });
    });
    var codeMirror6Nodes = Array.prototype.slice.call(
      document.querySelectorAll('.cm-content[contenteditable="true"]'),
      0,
      8
    );
    codeMirror6Nodes.forEach(function (node, index) {
      var view = advancedPdfCodeMirror6View(node);
      if (!view) return;
      var value = view.state.doc.toString();
      if (typeof value !== 'string' || value.length > 1000000) {
        throw new Error('Advanced PDF CodeMirror 6 snapshot exceeded the allowed boundary.');
      }
      snapshots.push({
        adapter: 'codemirror6',
        editorInstanceId: advancedPdfEditorInstanceId(node, view),
        editorKey: 'codemirror6:' + index,
        value: value
      });
    });
    return { snapshots: snapshots, templateId: templateId };
  }

  function validateAdvancedPdfEditorSnapshotResult(value, templateId) {
    if (
      !isPlainRecord(value)
      || !hasOnlyKeys(value, ['snapshots', 'templateId'])
      || value.templateId !== templateId
      || !Array.isArray(value.snapshots)
      || value.snapshots.length > 24
    ) return false;
    var instanceIds = {};
    var keys = {};
    return value.snapshots.every(function (snapshot) {
      if (
        !isPlainRecord(snapshot)
        || !hasOnlyKeys(snapshot, ['adapter', 'editorInstanceId', 'editorKey', 'value'])
        || (snapshot.adapter !== 'ace'
          && snapshot.adapter !== 'codemirror'
          && snapshot.adapter !== 'codemirror6')
        || typeof snapshot.editorInstanceId !== 'string'
        || !/^[a-f0-9]{32}$/.test(snapshot.editorInstanceId)
        || typeof snapshot.editorKey !== 'string'
        || typeof snapshot.value !== 'string'
        || snapshot.value.length > 1000000
        || keys[snapshot.editorKey]
        || instanceIds[snapshot.editorInstanceId]
      ) return false;
      var expected = snapshot.adapter === 'ace'
        ? /^ace:[0-7]$/
        : snapshot.adapter === 'codemirror'
          ? /^codemirror:[0-7]$/
          : /^codemirror6:[0-7]$/;
      if (!expected.test(snapshot.editorKey)) return false;
      keys[snapshot.editorKey] = true;
      instanceIds[snapshot.editorInstanceId] = true;
      return true;
    });
  }

  // FSM reads intentionally use only this page's AMD loader. They never recover
  // a missing capability by opening another page or exposing a persistent API.
  var fsmRecordType = 'customrecord_nx_configuration';
  // Exact JSON is read by the shared lexical XML reader.

  function isFsmId(value) {
    return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
  }

  function fsmId(value) {
    if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
    return isFsmId(value) ? value : null;
  }

  function isFsmContext(value) {
    return isPlainRecord(value) && hasOnlyKeys(value, ['accountId', 'roleId'])
      && typeof value.accountId === 'string' && /^[a-z\d_-]{1,128}$/i.test(value.accountId)
      && isFsmId(value.roleId);
  }

  function fsmContext(runtime) {
    var user = runtime.getCurrentUser();
    var context = { accountId: runtime.accountId, roleId: fsmId(user && user.role) };
    if (!isFsmContext(context)) throw new Error('FSM account or role identity is unavailable.');
    return context;
  }

  function sameFsmContext(a, b) {
    return a.accountId === b.accountId && a.roleId === b.roleId;
  }

  function fsmGuard(runtime, context) {
    if (!pageMatchesRequest(directRequest.pageUrl) || Date.now() > directRequest.expiresAt
      || (runtime && !sameFsmContext(context, fsmContext(runtime)))) {
      throw new Error('FSM page, account, role or request lifetime changed.');
    }
  }

  function fsmLoadModules(names) {
    var req = typeof window.require === 'function' ? window.require : (typeof window.__nspRequire === 'function' ? window.__nspRequire : null);
    var reqPromise = req ? Promise.resolve(req) : ensureSuiteScript2Context();
    return reqPromise.then(function (loader) {
      return new Promise(function (resolve, reject) {
        var settled = false;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          reject(new Error('FSM SuiteScript module load timed out.'));
        }, Math.max(0, Math.min(2000, directRequest.expiresAt - Date.now())));
        function finish(error, modules) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error) reject(error); else resolve(modules);
        }
        try {
          loader(names, function () { finish(null, Array.prototype.slice.call(arguments)); }, function (error) { finish(error); });
        } catch (error) { finish(error); }
      });
    });
  }

  function fsmFailureStatus(error) {
    var permission = /^(?:INSUFFICIENT_PERMISSION|PERMISSION_VIOLATION|SSS_PERMISSION_VIOLATION|SSS_NO_PERMISSION|SSS_PERMISSION_DENIED)$/;
    return error && (permission.test(String(error.name || '')) || permission.test(String(error.code || '')))
      ? 'denied' : 'unavailable';
  }

  function fsmVersionMetadata(externalId) {
    var match = /^raccodeck:fsm:v1:([1-9]\d{0,19}):(version|backup):([^:]+):source:([1-9]\d{0,19})$/i.exec(externalId);
    if (!match) return null;
    if (match[2].toLowerCase() === 'version') {
      var version = Number(match[3]);
      return /^[1-9]\d*$/.test(match[3]) && Number.isSafeInteger(version)
        ? { kind: 'version', familyId: match[1], version: version, sourceId: match[4] } : null;
    }
    return /^[a-f\d]{8}-[a-f\d]{4}-[1-5][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(match[3])
      ? { kind: 'backup', familyId: match[1], nonce: match[3].toLowerCase(), sourceId: match[4] } : null;
  }

  function fsmSummary(id, read) {
    var name = read('name');
    var externalId = read('externalid');
    var inactive = read('isinactive');
    if (name === null) name = '';
    if (externalId === null) externalId = '';
    if (!isFsmId(id) || typeof name !== 'string' || name.length > 1024
      || typeof externalId !== 'string' || externalId.length > 1024
      || [true, false, 'T', 'F'].indexOf(inactive) < 0) return null;
    return { id: id, name: name, isInactive: inactive === true || inactive === 'T', externalId: externalId, version: fsmVersionMetadata(externalId) };
  }

  function fsmIdAfter(a, b) {
    return !b || a.length > b.length || (a.length === b.length && a > b);
  }

  function fsmWireWithin(value) {
    return new Blob([JSON.stringify(value)]).size <= 5500000;
  }

  async function fsmCurrentRecord(runtime, context) {
    fsmGuard(runtime, context);
    var url = new URL(directRequest.pageUrl);
    if (url.pathname.toLowerCase() !== '/app/common/custom/custrecordentry.nl') return { unresolved: false };
    var id = url.searchParams.get('id');
    if (!isFsmId(id)) return { unresolved: false };
    if (url.searchParams.getAll('id').length !== 1 || url.searchParams.getAll('rectype').length > 1) return { unresolved: true };

    if (typeof window.nlapiGetRecordType === 'function') {
      var nlType = String(window.nlapiGetRecordType() || '').toLowerCase();
      if (nlType && nlType !== fsmRecordType) return { unresolved: false };
      if (nlType === fsmRecordType) {
        var nlId = typeof window.nlapiGetRecordId === 'function' ? String(window.nlapiGetRecordId() || '') : id;
        return { unresolved: false, id: nlId === id ? id : undefined };
      }
    }

    try {
      var currentModules = await fsmLoadModules(['N/currentRecord']);
      fsmGuard(runtime, context);
      var current = currentModules[0].get();
      fsmGuard(runtime, context);
      if (current && typeof current.type === 'string' && current.type && !/^customrecord\d*$/i.test(current.type)) {
        if (current.type.toLowerCase() !== fsmRecordType) return { unresolved: false };
        return fsmId(current.id) === id ? { unresolved: false, id: id } : { unresolved: true };
      }
    } catch (_error) {
      // View pages may lack N/currentRecord; metadata can still prove the type.
      fsmGuard(runtime, context);
    }
    var rectype = url.searchParams.get('rectype');
    if (!isFsmId(rectype)) return { unresolved: true };
    try {
      var queryModules = await fsmLoadModules(['N/query']);
      fsmGuard(runtime, context);
      // Only definition metadata uses SuiteQL. The instance catalogue uses N/search.
      var rows = queryModules[0].runSuiteQL({
        query: 'SELECT internalid, scriptid FROM customrecordtype WHERE LOWER(scriptid) = ?',
        params: [fsmRecordType],
      }).asMappedResults();
      if (!Array.isArray(rows) || rows.length !== 1
        || String(rows[0].scriptid).toLowerCase() !== fsmRecordType || !fsmId(rows[0].internalid)) return { unresolved: true };
      return { unresolved: false, id: fsmId(rows[0].internalid) === rectype ? id : undefined };
    } catch (_error) { fsmGuard(runtime, context); return { unresolved: true }; }
  }

  async function listFsmConfigurations(payload) {
    var context = null;
    var runtime;
    try {
      runtime = (await fsmLoadModules(['N/runtime']))[0];
      context = fsmContext(runtime);
      fsmGuard(runtime, context);
      var search = (await fsmLoadModules(['N/search']))[0];
      fsmGuard(runtime, context);
      var pageSize = payload.pageSize || 100;
      var filters = [['isinactive', 'is', 'T'], 'OR', ['isinactive', 'is', 'F']];
      if (payload.cursor) filters = [filters, 'AND', ['internalidnumber', 'greaterthan', payload.cursor]];
      var rows = search.create({
        type: fsmRecordType,
        filters: filters,
        columns: [search.createColumn({ name: 'internalid', sort: search.Sort.ASC }), 'name', 'isinactive', 'externalid'],
      }).run().getRange({ start: 0, end: pageSize + 1 });
      fsmGuard(runtime, context);
      var items = [];
      var malformed = !Array.isArray(rows) || rows.length > pageSize + 1;
      var previous = payload.cursor;
      if (!malformed) {
        for (var index = 0; index < rows.length; index++) {
          var row = rows[index];
          var summary = safeCall(function () {
            return fsmSummary(fsmId(row.id), function (fieldId) { return row.getValue({ name: fieldId }); });
          }, null);
          if (!summary || !fsmIdAfter(summary.id, previous)) { malformed = true; break; }
          previous = summary.id;
          if (index < pageSize) items.push(summary);
        }
      }
      var current = await fsmCurrentRecord(runtime, context);
      fsmGuard(runtime, context);
      var more = !malformed && rows.length > pageSize;
      var result = {
        status: malformed || more || current.unresolved ? 'incomplete' : (!items.length && !payload.cursor ? 'empty' : 'complete'),
        items: items,
        nextCursor: more ? items[items.length - 1].id : null,
        context: context,
      };
      if (current.id) result.currentRecordId = current.id;
      if (malformed) result.message = 'FSM catalogue metadata was incomplete or not in unique ID order.';
      else if (current.unresolved) result.message = 'The catalogue is available, but the current page record type could not be verified.';
      return result;
    } catch (error) {
      return { status: fsmFailureStatus(error), items: [], nextCursor: null, context: context,
        message: fsmFailureStatus(error) === 'denied' ? 'Access to the FSM configuration catalogue was denied.' : 'The FSM configuration catalogue is unavailable in this page context.' };
    }
  }

  async function readFsmConfiguration(payload) {
    var context = null;
    var runtime;
    try {
      runtime = (await fsmLoadModules(['N/runtime']))[0];
      context = fsmContext(runtime);
      fsmGuard(runtime, context);
      if (payload.context && !sameFsmContext(context, payload.context)) throw new Error('FSM account or role changed.');
      var recordModules = await fsmLoadModules(['N/record', 'N/url']);
      var recordModule = recordModules[0];
      fsmGuard(runtime, context);
      var options = { type: fsmRecordType, id: payload.id, isDynamic: false };
      var record = typeof recordModule.load.promise === 'function'
        ? await recordModule.load.promise(options) : recordModule.load(options);
      fsmGuard(runtime, context);
      if (!record || fsmId(record.id) !== payload.id || (record.type && String(record.type).toLowerCase() !== fsmRecordType)) {
        throw new Error('FSM loaded record identity did not match the selected record.');
      }
      var exact = await __NSP_FSM_EXACT_SOURCE__(payload.id, recordModules[1], function () { fsmGuard(runtime, context); }, directRequest.expiresAt);
      var summary = { id: exact.id, name: exact.name, externalId: exact.externalId, isInactive: exact.isInactive, version: fsmVersionMetadata(exact.externalId) };
      var source = exact.source;
      fsmGuard(runtime, context);
      if (!summary || typeof source !== 'string' || source.length > 5000000) {
        return { status: 'incomplete', snapshot: null, context: context, message: 'The exact FSM configuration or metadata could not be read within the supported limits.' };
      }
      var snapshot = Object.assign({}, summary, { source: source, context: context });
      var result = { status: 'complete', snapshot: snapshot, context: context };
      if (!fsmWireWithin(result)) return { status: 'incomplete', snapshot: null, context: context, message: 'The exact FSM configuration exceeds the read response limit.' };
      fsmGuard(runtime, context);
      return result;
    } catch (error) {
      return { status: error && error.code === 'FSM_EXACT_INCOMPLETE' ? 'incomplete' : fsmFailureStatus(error), snapshot: null, context: context,
        message: fsmFailureStatus(error) === 'denied' ? 'Access to the FSM configuration was denied.' : 'The selected FSM configuration is unavailable in this page context.' };
    }
  }

  // Read only actual module identity in one precisely selected document. This
  // neither exposes a runner nor installs a page handler. Missing identity is
  // unavailable, never inferred from an id query parameter or a role label.
  function readRecordActionIdentity(payload) {
    var host = document, hostRoot = host.documentElement, hostBody = host.body;
    var frames = host.querySelectorAll('iframe#classicIframe');
    if (frames.length > 1) throw new Error('Record document is ambiguous.');
    var frame = frames.length ? frames[0] : null;
    var doc = frame ? frame.contentDocument : host;
    var owner = doc && doc.defaultView;
    var root = doc && doc.documentElement, body = doc && doc.body;
    function current() {
      if (!owner || !doc || !body || !body.isConnected || owner.document !== doc
        || doc.documentElement !== root || doc.body !== body || host.documentElement !== hostRoot || host.body !== hostBody
        || !pageMatchesRequest(directRequest.pageUrl) || Date.now() >= directRequest.expiresAt
        || owner.location.href !== payload.contentUrl || new URL(payload.contentUrl).origin !== new URL(directRequest.pageUrl).origin
        || (frame && (!frame.isConnected || frame.contentDocument !== doc || frame.contentWindow !== owner
          || new URL(frame.getAttribute('src') || '', directRequest.pageUrl).href !== payload.contentUrl))) {
        throw new Error('Record document changed or is unavailable.');
      }
    }
    current();
    var loader = typeof owner.require === 'function' ? owner.require : owner.__nspRequire;
    if (typeof loader !== 'function') throw new Error('Record runtime identity is unavailable.');
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () { if (!settled) { settled = true; reject(new Error('Record identity timed out.')); } }, Math.max(1, directRequest.expiresAt - Date.now()));
      function finish(error, result) { if (settled) return; settled = true; clearTimeout(timer); if (error) reject(error); else resolve(result); }
      try { loader(['N/runtime', 'N/currentRecord'], function (runtime, currentRecord) {
        try {
          current();
          var user = runtime.getCurrentUser(), record = currentRecord.get();
          var value = { accountId: runtime.accountId, roleId: fsmId(user && user.role), recordType: record && record.type,
            recordId: fsmId(record && record.id), contentUrl: payload.contentUrl };
          if (typeof value.accountId !== 'string' || !/^[a-z\d_-]{1,80}$/i.test(value.accountId)
            || !new URL(payload.contentUrl).hostname.startsWith(value.accountId.toLowerCase().replace(/_/g, '-') + '.')
            || !value.roleId || !value.recordId || typeof value.recordType !== 'string' || !/^[a-z][a-z\d_]{0,99}$/i.test(value.recordType)) {
            throw new Error('Record account, role, type or id is unavailable.');
          }
          current();
          finish(null, value);
        } catch (error) { finish(error); }
      }, function (error) { finish(error); }); } catch (error) { finish(error); }
    });
  }

  var handlers = {
    stockInventoryContext: function (payload) { return __NSP_STOCK_INVENTORY__('stockInventoryContext', payload, directRequest); },
    stockInventoryRead: function (payload) { return __NSP_STOCK_INVENTORY__('stockInventoryRead', payload, directRequest); },
    recordActionIdentity: readRecordActionIdentity,
    nativePopupEvidence: function (payload) { return __NSP_NATIVE_POPUP_EVIDENCE__(payload); },
    advancedPdfEditorSnapshot: readAdvancedPdfEditorSnapshot,
    currentRecordSnapshot: readCurrentRecordSnapshot,
    exposeConsoleModules: runExposeConsoleModules,
    fieldHelpAuditHistory: readFieldHelpAuditHistory,
    fieldHelpSnapshot: readFieldHelpSnapshot,
    getLineIds: runGetLineIds,
    listFsmConfigurations: listFsmConfigurations,
    readFsmConfiguration: readFsmConfiguration,
    recordObjectSnapshot: readRecordObjectSnapshot,
    recordScriptWorkflowSummary: readRecordScriptWorkflowSummary,
    savedSearchDefinition: readSavedSearchDefinition,
    refreshSublistMachine: runRefreshSublistMachine,
    resolveSuiteletContext: resolveSuiteletContext,
    resetFormSubmitState: runResetFormSubmitState,
    suiteql: runSuiteQl,
    transactionJourneySearch: readTransactionJourney,
  };

  function isPlainRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function hasOnlyKeys(value, required, optional) {
    var keys = Object.keys(value);
    var allowed = required.concat(optional || []);
    return required.every(function (key) {
      return Object.prototype.hasOwnProperty.call(value, key);
    }) && keys.every(function (key) {
      return allowed.indexOf(key) >= 0;
    });
  }

  function isBoundedString(value, maximum, allowEmpty) {
    return typeof value === 'string'
      && value.length <= maximum
      && (allowEmpty || value.trim().length > 0)
      && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
  }

  function isSuiteletIdentifier(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
  }

  function isSavedSearchIdentifier(value) {
    return typeof value === 'string' && /^(?:[1-9]\d{0,19}|customsearch_[A-Za-z0-9_]{1,115})$/i.test(value);
  }

  function isBoundedInteger(value, minimum, maximum) {
    return Number.isSafeInteger(value) && value >= minimum && value <= maximum;
  }

  function isOptionalBoundedInteger(value, minimum, maximum) {
    return value === undefined || isBoundedInteger(value, minimum, maximum);
  }

  function isIdentifierArray(value, maximum) {
    return Array.isArray(value)
      && value.length <= maximum
      && value.every(function (item) {
        return isBoundedString(item, 128, false);
      });
  }

  function validatePayload(command, payload) {
    if (command === 'stockInventoryContext' || command === 'stockInventoryRead') {
      if (!isPlainRecord(payload) || typeof payload.contentUrl !== 'string' || payload.contentUrl.length > 32768) return false;
      try {
        var inventoryUrl = new URL(payload.contentUrl);
        if (inventoryUrl.protocol !== 'https:' || inventoryUrl.username || inventoryUrl.password || inventoryUrl.port
          || !/(^|\.)netsuite(?:-staging)?\.com$/i.test(inventoryUrl.hostname)) return false;
      } catch (_inventoryUrlError) { return false; }
      if (command === 'stockInventoryContext') return hasOnlyKeys(payload, ['contentUrl']);
      var inventoryId = function (value) { return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value); };
      var inventorySessionUserId = function (value) { return typeof value === 'string' && value.trim() === value && /^-?[1-9]\d{0,19}$/.test(value); };
      var expected = payload.expectedContext, transaction = payload.transaction;
      return hasOnlyKeys(payload, ['contentUrl', 'itemId', 'expectedContext'], ['transaction']) && inventoryId(payload.itemId)
        && isPlainRecord(expected) && hasOnlyKeys(expected, ['accountId', 'roleId', 'userId'])
        && typeof expected.accountId === 'string' && /^[a-z\d_-]{1,80}$/i.test(expected.accountId)
        && inventoryId(expected.roleId) && inventorySessionUserId(expected.userId)
        && (transaction === undefined || (isPlainRecord(transaction) && hasOnlyKeys(transaction, ['id', 'locationField'], ['lineKey'])
          && inventoryId(transaction.id) && (transaction.lineKey === undefined || inventoryId(transaction.lineKey))
          && ['inventorylocation', 'location'].includes(transaction.locationField)));
    }
    if (command === 'recordActionIdentity') return isPlainRecord(payload) && hasOnlyKeys(payload, ['contentUrl'])
      && typeof payload.contentUrl === 'string' && payload.contentUrl.length > 0 && payload.contentUrl.length <= 32768;
    if (!isPlainRecord(payload)) return false;
    try {
      if (JSON.stringify(payload).length > 1100000) return false;
    } catch (_error) {
      return false;
    }

    if (command === 'nativePopupEvidence') {
      var tokenPattern = /^[a-f0-9]{32}$/;
      var required = ['phase', 'target', 'contentUrl', 'documentToken'];
      if (payload.phase === 'confirm') required.push('candidates');
      if (!hasOnlyKeys(payload, required) || (payload.phase !== 'locate' && payload.phase !== 'confirm')
        || (payload.target !== 'host' && payload.target !== 'classicIframe')
        || typeof payload.documentToken !== 'string' || !tokenPattern.test(payload.documentToken)
        || !isBoundedString(payload.contentUrl, 4096, false)) return false;
      try {
        var popupUrl = new URL(payload.contentUrl);
        if (payload.contentUrl !== 'about:blank' && (popupUrl.href !== payload.contentUrl || popupUrl.protocol !== 'https:'
          || popupUrl.username || popupUrl.password || popupUrl.port || !/(^|\.)netsuite(?:-staging)?\.com$/i.test(popupUrl.hostname))) return false;
      } catch (_error) { return false; }
      return payload.phase === 'locate' || (Array.isArray(payload.candidates) && payload.candidates.length <= 64
        && payload.candidates.every(function (candidate) { return isPlainRecord(candidate) && hasOnlyKeys(candidate, ['token'])
          && typeof candidate.token === 'string' && tokenPattern.test(candidate.token); })
        && new Set(payload.candidates.map(function (candidate) { return candidate.token; })).size === payload.candidates.length);
    }
    if (command === 'advancedPdfEditorSnapshot') {
      return hasOnlyKeys(payload, ['templateId'])
        && isAdvancedPdfTemplateId(payload.templateId);
    }
    if (command === 'listFsmConfigurations') {
      return hasOnlyKeys(payload, [], ['cursor', 'pageSize'])
        && (payload.cursor === undefined || isFsmId(payload.cursor))
        && isOptionalBoundedInteger(payload.pageSize, 1, 100);
    }
    if (command === 'readFsmConfiguration') {
      return hasOnlyKeys(payload, ['id'], ['context']) && isFsmId(payload.id)
        && (payload.context === undefined || isFsmContext(payload.context));
    }
    if (command === 'currentRecordSnapshot' || command === 'recordObjectSnapshot') {
      var snapshotKeys = ['fieldLimit', 'sublistFieldLimit', 'sublistLineLimit'];
      if (command === 'currentRecordSnapshot') snapshotKeys.push('fieldIds');
      return hasOnlyKeys(payload, [], snapshotKeys)
        && (payload.fieldIds === undefined || (command === 'currentRecordSnapshot' && isIdentifierArray(payload.fieldIds, 250)))
        && isOptionalBoundedInteger(payload.fieldLimit, 0, 500)
        && isOptionalBoundedInteger(payload.sublistFieldLimit, 0, 100)
        && isOptionalBoundedInteger(payload.sublistLineLimit, 0, 500);
    }
    if (command === 'suiteql') {
      return hasOnlyKeys(payload, ['query'], ['pageSize'])
        && isBoundedString(payload.query, 1000000, false)
        && isOptionalBoundedInteger(payload.pageSize, 1, 1000);
    }
    if (command === 'savedSearchDefinition') {
      return hasOnlyKeys(payload, ['id'], ['searchType'])
        && isSavedSearchIdentifier(payload.id)
        && (payload.searchType === undefined || isSuiteletIdentifier(payload.searchType));
    }
    if (command === 'transactionJourneySearch') {
      var transactionTarget = parseTransactionJourneyTarget(payload.url);
      return hasOnlyKeys(payload, ['recordId', 'recordType', 'url'], ['documentTimeOrigin'])
        && (payload.documentTimeOrigin === undefined || (payload.recordType !== 'cashsale' && Number.isFinite(payload.documentTimeOrigin) && payload.documentTimeOrigin > 0))
        && transactionTarget
        && payload.recordId === transactionTarget.recordId
        && normalizeTransactionRecordType(payload.recordType) === transactionTarget.recordType
        && Array.from(transactionTarget.url.searchParams.keys()).every(function (key) { return key === 'id'; })
        && !transactionTarget.url.hash;
    }
    if (command === 'fieldHelpAuditHistory') {
      return (
        payload &&
        (payload.recordId === undefined || (typeof payload.recordId === 'string' && isBoundedString(payload.recordId, 256, false))) &&
        (payload.fieldId === undefined || isBoundedString(payload.fieldId, 256, false))
      );
    }
    if (command === 'fieldHelpSnapshot') {
      return (
        payload &&
        typeof payload.fieldId === 'string' &&
        isBoundedString(payload.fieldId, 256, false) &&
        (payload.sublistId === undefined || isBoundedString(payload.sublistId, 256, false)) &&
        (payload.lineIndex === undefined || typeof payload.lineIndex === 'number') &&
        (payload.recordType === undefined || isBoundedString(payload.recordType, 256, false)) &&
        (payload.recordId === undefined || isBoundedString(payload.recordId, 256, false))
      );
    }
    if (command === 'getLineIds') {
      return hasOnlyKeys(payload, ['sublists'])
        && isIdentifierArray(payload.sublists, 100);
    }
    if (command === 'refreshSublistMachine') {
      return hasOnlyKeys(payload, ['machine'])
        && isBoundedString(payload.machine, 128, false);
    }
    if (command === 'resolveSuiteletContext') {
      return hasOnlyKeys(payload, ['scriptId'], ['deployId'])
        && isSuiteletIdentifier(payload.scriptId)
        && (payload.deployId === undefined
          || isSuiteletIdentifier(payload.deployId));
    }
    return (
      command === 'exposeConsoleModules'
      || command === 'recordScriptWorkflowSummary'
      || command === 'resetFormSubmitState'
    ) && Object.keys(payload).length === 0;
  }

  function pageMatchesRequest(pageUrl) {
    try {
      var requested = new URL(pageUrl);
      var current = new URL(window.location.href);
      return requested.protocol === 'https:'
        && /(^|\.)netsuite(?:-staging)?\.com$/i.test(requested.hostname)
        && requested.origin === current.origin
        && requested.pathname === current.pathname
        && requested.search === current.search;
    } catch (_error) {
      return false;
    }
  }

  var directRequest = typeof __NSP_DIRECT_PAGE_READ__ === 'undefined'
    ? null
    : __NSP_DIRECT_PAGE_READ__;
  if (
    !isPlainRecord(directRequest)
    || !hasOnlyKeys(
      directRequest,
      ['command', 'correlationId', 'expiresAt', 'pageUrl', 'payload', 'source'],
    )
    || directRequest.source !== 'netsuite-powertoys-page-read-main'
    || !isBoundedString(directRequest.correlationId, 128, false)
    || !isBoundedInteger(directRequest.expiresAt, 0, Number.MAX_SAFE_INTEGER)
    || directRequest.expiresAt < Date.now()
    || directRequest.expiresAt > Date.now() + 30500
    || !pageMatchesRequest(directRequest.pageUrl)
    || !Object.prototype.hasOwnProperty.call(handlers, directRequest.command)
    || !validatePayload(directRequest.command, directRequest.payload)
  ) {
    throw new Error('Invalid direct page read envelope.');
  }

  return Promise.resolve()
    .then(function () {
      return handlers[directRequest.command](directRequest.payload);
    })
    .then(function (data) {
      if (
        directRequest.command === 'advancedPdfEditorSnapshot'
        && !validateAdvancedPdfEditorSnapshotResult(data, directRequest.payload.templateId)
      ) {
        throw new Error('Advanced PDF editor snapshot result failed schema or correlation validation.');
      }
      return {
        command: directRequest.command,
        correlationId: directRequest.correlationId,
        result: { ok: true, data: data },
        source: 'netsuite-powertoys-page-read-main',
      };
    })
    .catch(function (error) {
      var message = error && error.message ? String(error.message) : String(error);
      return {
        command: directRequest.command,
        correlationId: directRequest.correlationId,
        result: { ok: false, error: message.slice(0, 4096) || 'Page read failed.' },
        source: 'netsuite-powertoys-page-read-main',
      };
    });
})();
