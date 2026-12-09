import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { runReadOnlySuiteQl } from '../../core/page-bridge/page-bridge';
import { createDataTable } from '../../core/ui-kit/data-table';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { serializeRowsToTsv, appendGoogleSheetsButton } from '../../core/export/google-sheets-stream';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { createSemanticBadge, type SemanticBadgeTone } from '../../core/ui-kit/semantic-badge';
import { createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { t, subscribeToLocale } from '../../ui/i18n';

export function formatLogBadge(ownerDocument: Document, type: string): HTMLElement {
  const upper = (type || 'LOG').toUpperCase();
  const tones: Record<string, SemanticBadgeTone> = { DEBUG: 'info', AUDIT: 'neutral', ERROR: 'danger', EMERGENCY: 'danger' };
  const badge = createSemanticBadge(ownerDocument, upper, tones[upper] ?? 'neutral', { compact: true });
  badge.className = `nsp-log-badge nsp-log-${Object.hasOwn(tones, upper) ? upper.toLowerCase() : 'other'}`;
  if (upper === 'ERROR' || upper === 'EMERGENCY') badge.prepend(createSvgIcon(ownerDocument, 'warning', { size: 12 }));
  return badge;
}

interface ScriptLogCopyOwner { scope?: LifecycleScope; isCurrent?: () => boolean; }

function installScriptLogCopy(button: HTMLButtonElement, value: string, owner: ScriptLogCopyOwner = {}): void {
  const current = () => button.isConnected && !owner.scope?.signal.aborted && (!owner.isCurrent || owner.isCurrent());
  const status = createRedwoodStatus(button.ownerDocument, '');
  button.after(status.element);
  const copy = async () => {
    if (button.disabled || !current()) return;
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    try {
      await copyTextToClipboard(value, button.ownerDocument, { allowFallback: false, signal: owner.scope?.signal, timeoutMs: 5000 });
      if (current()) status.setText(t('inspectionCopyComplete', 'Copied'));
    } catch {
      if (current()) status.setText(t('inspectionCopyFailed', 'Copy failed — retry'));
    } finally {
      if (current()) { button.disabled = false; button.removeAttribute('aria-busy'); }
    }
  };
  button.addEventListener('click', copy);
  owner.scope?.add(() => { button.removeEventListener('click', copy); button.disabled = true; });
}

export function linkifyRecordReferences(ownerDocument: Document, text: string): (HTMLElement | Text)[] {
  const recordPattern = /\b(customer|salesorder|invoice|estimate|cashsale|purchaseorder|item|vendor|employee|customrecord_[a-z0-9_]+):(\d+)\b/gi;
  const nodes: (HTMLElement | Text)[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = recordPattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(ownerDocument.createTextNode(text.slice(lastIndex, match.index)));
    }

    const [fullMatch, recType, recId] = match;
    const cleanType = recType.toLowerCase();
    let href = `/app/accounting/transactions/transaction.nl?id=${recId}`;
    if (cleanType === 'customer') {
      href = `/app/common/entity/cust.nl?id=${recId}`;
    } else if (cleanType === 'vendor') {
      href = `/app/common/entity/vendor.nl?id=${recId}`;
    } else if (cleanType === 'employee') {
      href = `/app/common/entity/employee.nl?id=${recId}`;
    } else if (cleanType === 'item') {
      href = `/app/common/item/item.nl?id=${recId}`;
    } else if (cleanType.startsWith('customrecord_')) {
      // A custom-record script ID is not its numeric rectype. Keep the reference
      // as text until the shared definition resolver can establish that mapping.
      nodes.push(ownerDocument.createTextNode(fullMatch));
      lastIndex = recordPattern.lastIndex;
      continue;
    }

    const a = ownerDocument.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.cssText = 'color:#0284c7;text-decoration:underline;font-weight:600;';
    a.textContent = fullMatch;
    nodes.push(a);

    lastIndex = recordPattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(ownerDocument.createTextNode(text.slice(lastIndex)));
  }

  return nodes.length > 0 ? nodes : [ownerDocument.createTextNode(text)];
}

export function renderLogDetailContent(ownerDocument: Document, rawDetail: string, owner: ScriptLogCopyOwner = {}): HTMLElement {
  const container = ownerDocument.createElement('div');
  container.className = 'nsp-log-detail-container';
  container.style.cssText = 'display:flex;flex-direction:column;gap:4px;';

  const trimmed = rawDetail.trim();
  let isJson = false;
  let formattedJson = '';

  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      const parsed = JSON.parse(trimmed);
      formattedJson = JSON.stringify(parsed, null, 2);
      isJson = true;
    } catch {
      isJson = false;
    }
  }

  // Header toolbar inside detail cell
  const toolbar = ownerDocument.createElement('div');
  toolbar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;';

  const tagGroup = ownerDocument.createElement('div');
  tagGroup.style.cssText = 'display:inline-flex;align-items:center;gap:4px;';

  if (isJson) {
    const jsonTag = ownerDocument.createElement('span');
    jsonTag.className = 'nsp-log-json-tag';
    jsonTag.style.cssText = 'padding:1px 5px;border-radius:4px;font-size:10px;font-weight:700;background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;';
    jsonTag.textContent = 'JSON';
    tagGroup.append(jsonTag);
  }

  const copyBtn = createRedwoodButton(ownerDocument, { icon: 'copy', label: isJson ? t('scriptLogsCopyJson', 'Copy JSON') : t('inspectionCopy', 'Copy'), variant: 'ghost' });
  copyBtn.classList.add('nsp-copy-log-btn');

  toolbar.append(tagGroup, copyBtn);
  installScriptLogCopy(copyBtn, isJson ? formattedJson : rawDetail, owner);
  container.append(toolbar);

  const code = ownerDocument.createElement('code');
  code.style.cssText = 'display:block;max-height:200px;overflow-y:auto;white-space:pre-wrap;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:12px;padding:6px 8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;color:#1e293b;';

  if (isJson) {
    code.textContent = formattedJson;
  } else {
    const nodes = linkifyRecordReferences(ownerDocument, rawDetail);
    for (const n of nodes) code.append(n);
  }

  container.append(code);
  return container;
}

class ScriptLogViewerUiEntry implements FeatureEntry {
  onAction(context: FeatureContext): void {
    openWorkbench({ initialFeatureId: 'script-log-viewer-ui', context });
  }

  async renderPanel(container: HTMLElement, context: FeatureContext, helpers: FeaturePanelHelpers): Promise<void> {
    container.textContent = '';
    const ownerDocument = container.ownerDocument;
    let requestId = 0;

    const root = ownerDocument.createElement('div');
    root.className = 'nsp-rds-scope nsp-inspection-panel';
    container.append(root);
    const session = createInspectionPanelSession(root, context, 'script-log-viewer-ui', () => {
      root.querySelectorAll('button').forEach((button) => button.disabled = true);
      helpers.setStatus({ text: t('inspectionTargetChanged', 'Page changed. Reopen the tool to inspect the current record.'), tone: 'warning' });
    });
    let resultsScope = new LifecycleScope();
    session.scope.add(() => resultsScope.dispose());
    session.scope.listen(session.signal, 'abort', () => { void resultsScope.dispose(); });
    const localeBindings: Array<() => void> = [];
    const bindText = (element: HTMLElement, key: string, fallback: string) => {
      const update = () => element.textContent = t(key, fallback);
      localeBindings.push(update); update();
    };
    session.scope.add(subscribeToLocale(() => localeBindings.forEach((update) => update())));
    root.style.display = 'flex';
    root.style.flexDirection = 'column';
    root.style.gap = '12px';

    const header = ownerDocument.createElement('div');
    const title = ownerDocument.createElement('h3');
    bindText(title, 'scriptLogsTitle', 'Script Execution Logs');
    title.style.margin = '0 0 8px 0';
    header.appendChild(title);

    const controls = ownerDocument.createElement('div');
    controls.style.display = 'grid';
    controls.style.gridTemplateColumns = 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))';
    controls.style.gap = '8px';

    const scriptInput = ownerDocument.createElement('input');
    scriptInput.type = 'text';
    scriptInput.placeholder = 'Filter by Script Name or ID';

    const typeSelect = ownerDocument.createElement('select');
    const types = ['All', 'DEBUG', 'ERROR', 'AUDIT', 'EMERGENCY'];
    for (const type of types) {
      const opt = ownerDocument.createElement('option');
      opt.value = type === 'All' ? '' : type;
      opt.textContent = type;
      typeSelect.appendChild(opt);
    }

    const searchInput = ownerDocument.createElement('input');
    searchInput.type = 'text';
    searchInput.placeholder = 'Search Title or Detail...';

    const loadBtn = createRedwoodButton(ownerDocument, { icon: 'refresh', label: t('scriptLogsFetch', 'Fetch Logs') });
    localeBindings.push(() => setRedwoodButtonLabel(loadBtn, t('scriptLogsFetch', 'Fetch Logs')));
    
    for (const [input, key, fallback] of [
      [scriptInput, 'scriptLogsScriptFilter', 'Script name or ID'],
      [typeSelect, 'scriptLogsTypeFilter', 'Log type'],
      [searchInput, 'scriptLogsTextFilter', 'Title or detail'],
    ] as const) {
      const label = ownerDocument.createElement('label');
      const text = ownerDocument.createElement('span'); bindText(text, key, fallback);
      label.append(text, input); controls.append(label);
    }
    controls.append(loadBtn);
    header.appendChild(controls);
    root.appendChild(header);

    const resultsContainer = ownerDocument.createElement('div');
    resultsContainer.setAttribute('aria-live', 'polite');
    resultsContainer.setAttribute('aria-atomic', 'false');
    resultsContainer.textContent = t('scriptLogsInitial', 'Click Fetch Logs to view execution logs.');
    root.appendChild(resultsContainer);

    loadBtn.addEventListener('click', async () => {
      if (loadBtn.disabled || !session.isCurrent()) return;
      void resultsScope.dispose();
      resultsScope = new LifecycleScope();
      const activeRequestId = ++requestId;
      const isCurrent = () => activeRequestId === requestId
        && session.isCurrent()
        && container.contains(root);
      loadBtn.disabled = true;
      loadBtn.setAttribute('aria-busy', 'true');
      resultsContainer.textContent = t('scriptLogsLoading', 'Loading logs...');
      helpers.setBusy(true);

      try {
        const whereClauses: string[] = [];
        
        if (scriptInput.value.trim()) {
           const script = scriptInput.value.trim().replace(/'/g, "''");
           whereClauses.push(`(script.name LIKE '%${script}%' OR script.id = '${script}')`);
        }
        
        if (['DEBUG', 'ERROR', 'AUDIT', 'EMERGENCY'].includes(typeSelect.value)) {
           whereClauses.push(`scriptNote.type = '${typeSelect.value}'`);
        }
        
        if (searchInput.value.trim()) {
           const search = searchInput.value.trim().replace(/'/g, "''");
           whereClauses.push(`(scriptNote.title LIKE '%${search}%' OR scriptNote.detail LIKE '%${search}%')`);
        }
        
        const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
        const sql = `SELECT scriptNote.internalid AS id, scriptNote.date AS date, scriptNote.title, scriptNote.detail, scriptNote.type, script.name as script_name FROM scriptNote INNER JOIN script ON scriptNote.scripttype = script.id ${whereSql} ORDER BY scriptNote.internalid DESC FETCH FIRST 150 ROWS ONLY`;

        const res = await runReadOnlySuiteQl(sql);
        if (!isCurrent()) return;
        
        if (!res.ok) {
           throw new Error(res.error);
        }

        resultsContainer.textContent = '';
        if (!res.data.rows.length) {
          resultsContainer.textContent = t('scriptLogsEmpty', 'No logs found.');
          return;
        }

        // Export Toolbar
        const exportToolbar = ownerDocument.createElement('div');
        exportToolbar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;';

        const countBadge = ownerDocument.createElement('div');
        countBadge.style.cssText = 'font-size:12px;font-weight:600;color:#64748b;';
        countBadge.textContent = `${res.data.rows.length} / 150 — ${t('scriptLogsBounded', 'Latest matching rows; not a complete log history.')}`;

        const btnGroup = ownerDocument.createElement('div');
        btnGroup.style.cssText = 'display:inline-flex;gap:6px;';

        const headers = ['Date', 'Type', 'Script', 'Title', 'Detail'];
        const exportRows = res.data.rows.map((row) => [
          String(row.date || ''),
          String(row.type || ''),
          String(row.script_name || ''),
          String(row.title || ''),
          String(row.detail || ''),
        ]);

        const sheetsBtn = appendGoogleSheetsButton(btnGroup, () => ({ headers, rows: exportRows }), false, undefined, { scope: resultsScope, isCurrent });
        sheetsBtn.classList.add('nsp-logs-sheets-btn');

        const copyTsvBtn = createRedwoodButton(ownerDocument, { icon: 'copy', label: t('scriptLogsCopyTsv', 'Copy TSV'), variant: 'ghost' });
        copyTsvBtn.classList.add('nsp-logs-tsv-btn');

        btnGroup.append(copyTsvBtn);
        installScriptLogCopy(copyTsvBtn, serializeRowsToTsv(headers, exportRows), { scope: resultsScope, isCurrent });
        exportToolbar.append(countBadge, btnGroup);
        resultsContainer.appendChild(exportToolbar);

        const { table, body } = createDataTable(headers, {
          document: ownerDocument,
          caption: t('scriptLogsTitle', 'Script Execution Logs'),
        });
        for (const row of res.data.rows) {
          const tr = ownerDocument.createElement('tr');
          const dateTd = ownerDocument.createElement('td');
          dateTd.textContent = String(row.date || '');
          dateTd.style.whiteSpace = 'nowrap';
          
          const typeTd = ownerDocument.createElement('td');
          typeTd.appendChild(formatLogBadge(ownerDocument, String(row.type || '')));
          
          const scriptTd = ownerDocument.createElement('td');
          scriptTd.textContent = String(row.script_name || '');
          
          const titleTd = ownerDocument.createElement('td');
          titleTd.textContent = String(row.title || '');
          
          const detailTd = ownerDocument.createElement('td');
          detailTd.appendChild(renderLogDetailContent(ownerDocument, String(row.detail || ''), { scope: resultsScope, isCurrent }));
          
          tr.append(dateTd, typeTd, scriptTd, titleTd, detailTd);
          body.appendChild(tr);
        }
        
        resultsContainer.appendChild(table);

      } catch (error: unknown) {
        if (isCurrent()) {
          resultsContainer.textContent = `Error: ${error instanceof Error ? error.message : String(error)}`;
        }
      } finally {
        if (isCurrent()) {
          loadBtn.disabled = false;
          loadBtn.removeAttribute('aria-busy');
          helpers.setBusy(false);
        }
      }
    });

    container.appendChild(root);
  }
}

export default new ScriptLogViewerUiEntry();
