import { createNetSuiteInternalHeaders } from '../../../core/netsuite/internal-client';

export type ScriptType = 'client' | 'user-event' | 'workflow';

export interface ScriptItem {
  id: string;
  scriptId?: string;
  name: string;
  type: ScriptType;
  status: 'Released' | 'Testing' | 'Not Deployed' | string;
  version?: '1.0' | '2.0' | '2.1' | string;
  functions?: string[];
  url?: string;
  owner?: string;
  details?: Record<string, string>;
}

export interface ActiveScriptsData {
  recordType?: string;
  recordId?: string;
  clientScripts: ScriptItem[];
  userEventScripts: ScriptItem[];
  workflows: ScriptItem[];
  error?: string;
}

/**
 * Normalizes text content by collapsing whitespace and trimming.
 */
function cleanText(text: string | null | undefined): string {
  return String(text ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse HTML content returned by NetSuite's scriptedrecord.nl page.
 */
export function parseScriptedRecordHtml(html: string, baseUrl?: string): ActiveScriptsData {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const clientScripts: ScriptItem[] = [];
  const userEventScripts: ScriptItem[] = [];
  const workflows: ScriptItem[] = [];

  const parseTable = (tableId: string, type: ScriptType, list: ScriptItem[]): void => {
    const table = doc.getElementById(tableId);
    if (!table) return;

    const thead = table.querySelector('thead tr') || table.querySelector('tr');
    const headers: string[] = thead
      ? Array.from(thead.querySelectorAll(':scope > th, :scope > td')).map((c) => cleanText(c.textContent))
      : [];

    const rows = Array.from(table.querySelectorAll('tbody tr'));
    const bodyRows = rows.length > 0 ? rows : Array.from(table.querySelectorAll('tr')).slice(1);

    for (const row of bodyRows) {
      const cells = Array.from(row.querySelectorAll(':scope > td'));
      if (cells.length === 0) continue;

      const details: Record<string, string> = {};
      headers.forEach((header, idx) => {
        if (header && cells[idx]) {
          details[header] = cleanText(cells[idx].textContent);
        }
      });

      // Name & Link
      const nameHeaderIndex = headers.findIndex((h) => /^(?:Script|Workflow|Name)$/i.test(h));
      const nameCell = nameHeaderIndex >= 0 ? cells[nameHeaderIndex] : cells[1] || cells[0];
      const name = cleanText(nameCell?.textContent);
      if (!name || /\bloading\b/i.test(name) || /^(?:select\.\.\.|no records to show)/i.test(name)) continue;

      const linkElem = nameCell?.querySelector('a[href]') ?? row.querySelector('a[href]');
      let href = linkElem?.getAttribute('href') ?? undefined;
      if (href && baseUrl) {
        try {
          href = new URL(href, baseUrl).href;
        } catch {
          // keep relative or raw
        }
      }

      // Status
      let status = details.Status || details['Release Status'] || '';
      const statusInput = row.querySelector('input[type="text"][title], input[type="text"][value], input[type="hidden"][name*="status" i]');
      if (statusInput) {
        status = cleanText(statusInput.getAttribute('title') || statusInput.getAttribute('value') || status);
      }
      const deployedCheckbox = row.querySelector('input[type="checkbox"][name*="deployed" i]');
      if (deployedCheckbox && !deployedCheckbox.hasAttribute('checked')) {
        if (!status || /^released$/i.test(status)) {
          status = 'Not Deployed';
        }
      }
      if (!status) status = 'Released';

      // API Version
      const version = (details['API Version'] || details.Version || '') as '1.0' | '2.0' | '2.1' | string;

      // ID
      let id = details['Script ID'] || details['Deployment ID'] || details.ID || details.id || '';
      if (!id && href) {
        try {
          const parsedUrl = new URL(href, 'https://netsuite.local');
          id = parsedUrl.searchParams.get('id') || '';
        } catch {
          // ignore
        }
      }
      if (!id) id = name;

      // Owner
      const owner = details.Owner || undefined;

      // Functions (for scripts)
      const functions: string[] = [];
      headers.forEach((header) => {
        if (/function$/i.test(header) && details[header]) {
          const fnLabel = header.replace(/\s*Function$/i, '');
          functions.push(`${fnLabel}: ${details[header]}`);
        }
      });

      // Workflow triggers
      if (type === 'workflow') {
        if (details['Trigger Type']) functions.push(`Trigger: ${details['Trigger Type']}`);
        if (details['Event Type']) functions.push(`Event: ${details['Event Type']}`);
        if (details['On Create']) functions.push(`On Create: ${details['On Create']}`);
        if (details['On View Or Update']) functions.push(`On Update: ${details['On View Or Update']}`);
      }

      list.push({
        id,
        scriptId: details['Script ID'] || id,
        name,
        type,
        status,
        version: version || undefined,
        functions: functions.length > 0 ? functions : undefined,
        url: href,
        owner,
        details,
      });
    }
  };

  parseTable('client_splits', 'client', clientScripts);
  parseTable('server_splits', 'user-event', userEventScripts);
  parseTable('workflows_splits', 'workflow', workflows);

  return {
    clientScripts,
    userEventScripts,
    workflows,
  };
}

/**
 * Fetch scripted record metadata using NetSuite internal request headers.
 */
export async function fetchScriptedRecordMetadata(
  recordType: string,
  options: { fetchFn?: typeof fetch; baseUrl?: string } = {},
): Promise<ActiveScriptsData> {
  const fetchFn = options.fetchFn ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchFn) {
    return {
      recordType,
      clientScripts: [],
      userEventScripts: [],
      workflows: [],
      error: 'Fetch API is unavailable in the current execution context.',
    };
  }

  const base = options.baseUrl ?? (typeof location !== 'undefined' ? location.origin : 'https://system.netsuite.com');
  const targetUrl = new URL('/app/common/scripting/scriptedrecord.nl', base);
  targetUrl.searchParams.set('id', recordType.toUpperCase());
  targetUrl.searchParams.set('e', 'T');

  try {
    const headers = createNetSuiteInternalHeaders({
      Accept: 'text/html, application/xhtml+xml, */*',
    });

    const response = await fetchFn(targetUrl.toString(), {
      method: 'GET',
      headers,
      credentials: 'include',
    });

    if (!response.ok) {
      return {
        recordType,
        clientScripts: [],
        userEventScripts: [],
        workflows: [],
        error: `NetSuite returned HTTP status ${response.status} when requesting scripted record metadata.`,
      };
    }

    const html = await response.text();
    const parsed = parseScriptedRecordHtml(html, base);
    return {
      ...parsed,
      recordType,
    };
  } catch (error) {
    return {
      recordType,
      clientScripts: [],
      userEventScripts: [],
      workflows: [],
      error: `Failed to fetch scripted record metadata: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * Introspect client scripts attached to the active window/DOM environment.
 */
export function introspectClientScriptsFromWindow(win: Window = window): ScriptItem[] {
  const items: ScriptItem[] = [];

  try {
    const nsWin = win as unknown as {
      NS?: {
        form?: {
          clientScript?: Record<string, unknown>;
          clientScripts?: Array<Record<string, unknown>>;
          eventHandlers?: Record<string, unknown>;
        };
      };
      clientScript?: Record<string, unknown>;
      nlapiEvents?: Record<string, unknown>;
    };

    // 1. NS.form.clientScript or window.clientScript
    const clientScriptObj = nsWin.NS?.form?.clientScript || nsWin.clientScript;
    if (clientScriptObj && typeof clientScriptObj === 'object') {
      const fns: string[] = [];
      for (const [key, val] of Object.entries(clientScriptObj)) {
        if (typeof val === 'function' || typeof val === 'string') {
          fns.push(key);
        }
      }
      if (fns.length > 0) {
        items.push({
          id: 'form_client_script',
          scriptId: 'form_client_script',
          name: 'Form Client Script',
          type: 'client',
          status: 'Released',
          functions: fns,
        });
      }
    }

    // 2. NS.form.clientScripts array
    const clientScriptsArray = nsWin.NS?.form?.clientScripts;
    if (Array.isArray(clientScriptsArray)) {
      for (let i = 0; i < clientScriptsArray.length; i++) {
        const cs = clientScriptsArray[i];
        if (!cs || typeof cs !== 'object') continue;
        const name = String(cs.name || cs.scriptId || `Client Script ${i + 1}`);
        const id = String(cs.scriptId || cs.id || `cs_${i + 1}`);
        const status = String(cs.status || 'Released');
        const version = String(cs.version || '2.x');
        items.push({
          id,
          scriptId: id,
          name,
          type: 'client',
          status,
          version,
        });
      }
    }
  } catch {
    // Ignore environment introspection errors
  }

  return items;
}

/**
 * Resolves current record type from Document and URL.
 */
export function resolveRecordTypeFromDoc(
  doc: Document = document,
  currentUrl: string = typeof location !== 'undefined' ? location.href : '',
): { recordType?: string; recordId?: string } {
  let recordId: string | undefined;
  let recordType: string | undefined;

  try {
    const parsed = new URL(currentUrl, doc.location?.href ?? 'https://netsuite.local');
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^\d+$/.test(idParam)) {
      recordId = idParam;
    }
    const rectypeParam = parsed.searchParams.get('rectype') || parsed.searchParams.get('recordtype');
    if (rectypeParam) {
      recordType = rectypeParam;
    }
  } catch {
    // ignore
  }

  if (!recordId) {
    const idInput = doc.querySelector<HTMLInputElement>('input[name="id"], input#id');
    if (idInput?.value && /^\d+$/.test(idInput.value)) {
      recordId = idInput.value;
    }
  }

  if (!recordType) {
    const recTypeElem = doc.querySelector('.uir-record-type, .uir-page-title .record-type, span.title_records');
    if (recTypeElem?.textContent?.trim()) {
      recordType = recTypeElem.textContent.trim();
    }
  }

  if (!recordType) {
    const titleElem = doc.querySelector('.uir-page-title .title, .title_records, h1.title, h1');
    const titleText = titleElem?.textContent?.trim() ?? '';
    const match = titleText.match(/^(Sales Order|Invoice|Purchase Order|Estimate|Opportunity|Customer|Vendor|Item|Employee|Cash Sale|Credit Memo|Custom Record)\b/i);
    if (match) {
      recordType = match[1].toLowerCase().replace(/\s+/g, '');
    }
  }

  return { recordType, recordId };
}

/**
 * Main entry point to introspect all active scripts and workflows on the record.
 */
export async function introspectActiveScripts(
  doc: Document = document,
  win: Window = window,
  options: { fetchFn?: typeof fetch; baseUrl?: string } = {},
): Promise<ActiveScriptsData> {
  const { recordType, recordId } = resolveRecordTypeFromDoc(doc, win.location?.href);
  const windowClientScripts = introspectClientScriptsFromWindow(win);

  if (!recordType) {
    return {
      recordId,
      clientScripts: windowClientScripts,
      userEventScripts: [],
      workflows: [],
    };
  }

  const result = await fetchScriptedRecordMetadata(recordType, options);
  result.recordId = recordId;

  // Merge any unique client scripts found in window
  for (const winScript of windowClientScripts) {
    if (!result.clientScripts.some((cs) => cs.id === winScript.id || cs.name === winScript.name)) {
      result.clientScripts.push(winScript);
    }
  }

  return result;
}
