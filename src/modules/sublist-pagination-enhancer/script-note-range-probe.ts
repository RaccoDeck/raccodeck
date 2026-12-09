import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { isComputedVisible } from '../../core/dom/visible';
import { captureScriptLogLiveActivity, captureScriptLogVisibleContext, type ScriptLogLiveActivity, type ScriptLogVisibleContext } from '../../core/netsuite/script-log-controls';
import { sha256JsonAuditHash } from '../../core/security/hash';
import { authorizeHighRiskDelegation, beginHighRiskAction, completeHighRiskAction } from '../../core/storage/write-power-mode';
import { t } from '../../ui/i18n';
import { mountScriptNoteRangeProbeUi, type ScriptNoteRangeProbeUi } from './script-note-range-probe-ui';

const ACTION_ID = 'script-note-range-probe.next-range';
const FEATURE_ID = 'sublist-pagination-enhancer';
const WAIT_MS = 10_000;
interface NativeFilter { id: string; control?: HTMLInputElement; value?: string; }
interface Snapshot { document: Document; visibleContext: ScriptLogVisibleContext; live: ScriptLogLiveActivity; form: HTMLFormElement; input: HTMLInputElement; data: HTMLElement; table: HTMLTableElement; label: string; total: number; ids: readonly string[]; headers: readonly string[]; url: string; view: HTMLInputElement; type: HTMLInputElement; filters: readonly NativeFilter[]; }
function range(value: string): readonly [number, number, number] | undefined { const match = value.match(/^\s*(\d+)\s+to\s+(\d+)\s+of\s+(\d+)\s*$/i); if (!match) return undefined; const values = match.slice(1).map(Number); return values.every(Number.isSafeInteger) ? values as [number, number, number] : undefined; }
function one<T extends Element>(document: Document, selector: string): T | undefined { const matches = document.querySelectorAll<T>(selector); return matches.length === 1 ? matches[0] : undefined; }
function isOwned(control: Element): boolean { return Boolean(control.closest('[data-nsp-injected], [data-nsp-script-log-controls], [id^="nsp-"]')); }
function publicFilterInput(form: HTMLFormElement, control: HTMLInputElement): boolean {
  return form.contains(control) && control.form === form && control.type === 'text'
    && !isOwned(control) && isComputedVisible(control) && !control.matches(':disabled') && !control.readOnly;
}
function optionalFilter(document: Document, form: HTMLFormElement, id: string): NativeFilter | undefined {
  // IDs are fixed native schema constants, not input supplied by a caller.
  // Include non-input aliases so a malformed or duplicate identifier cannot
  // silently be interpreted as an absent optional filter.
  const matches = document.querySelectorAll(`[id="${id}"], [name="${id}"]`);
  if (matches.length === 0) return { id };
  if (matches.length !== 1 || matches[0].tagName !== 'INPUT') return;
  const control = matches[0] as HTMLInputElement;
  // Validate public eligibility before touching value, including a control
  // outside this form that merely uses a matching HTML form attribute.
  if (control.id !== id || control.name !== id || !publicFilterInput(form, control)) return;
  return { id, control, value: control.value };
}
function filtersCurrent(document: Document, form: HTMLFormElement, filters: readonly NativeFilter[]): boolean { return filters.every(filter => { const next = optionalFilter(document, form, filter.id); return next !== undefined && next.control === filter.control && next.value === filter.value; }); }
function hasUnsupportedNativeInput(form: HTMLFormElement): boolean {
  const known = new Set(['inpt_searchid_1', 'inpt_ScriptNote_TYPE_2', 'inpt_scriptnoterange_3', 'ScriptNote_DATEfrom', 'ScriptNote_DATEto']);
  return Array.from(form.querySelectorAll<HTMLElement>('input, select, textarea')).some(control => {
    if (isOwned(control) || !isComputedVisible(control)) return false;
    if (control.tagName !== 'INPUT') return true;
    const input = control as HTMLInputElement;
    // Hidden transport fields and buttons are not public selection values.
    // Never read their value; an unknown visible editable control refuses.
    if (['hidden', 'button', 'submit', 'reset'].includes(input.type)) return false;
    return !known.has(input.id);
  });
}
function readHeaders(table: HTMLTableElement | undefined): readonly string[] {
  const head = table?.tHead;
  if (!head) return [];
  const rows = head.querySelectorAll<HTMLTableRowElement>(':scope > tr');
  if (rows.length !== 1) return [];
  const cells = Array.from(rows[0].querySelectorAll<HTMLTableCellElement>(':scope > td, :scope > th'));
  // Native Script1670 uses TD headings. TH remains compatible; only direct,
  // visible header cells in this table establish the captured column schema.
  if (cells.length !== 12 || cells.some(cell => cell.closest('table') !== table || !isComputedVisible(cell))) return [];
  return cells.map(cell => cell.innerText.trim());
}
function ids(table: HTMLTableElement, url: string): readonly string[] {
  const headers = readHeaders(table);
  const viewColumns = headers.flatMap((header, index) => header.toLowerCase() === 'view' ? [index] : []);
  if (table.tBodies.length !== 1 || headers.length !== 12 || viewColumns.length !== 1) return [];
  const rows = Array.from(table.tBodies[0].querySelectorAll<HTMLTableRowElement>(':scope > tr.uir-list-row-tr'));
  return rows.map(row => {
    const cells = row.querySelectorAll<HTMLTableCellElement>(':scope > td');
    if (cells.length !== headers.length || row.children.length !== cells.length
      || Array.from(cells).some(cell => cell.colSpan !== 1 || cell.rowSpan !== 1)) return '';
    const links = Array.from(cells[viewColumns[0]].querySelectorAll<HTMLAnchorElement>('a[href^="/app/common/scripting/scriptnote.nl?id="]'))
      .filter(link => link.closest('tr') === row && link.closest('table') === table);
    if (links.length !== 1) return '';
    const id = new URL(links[0].href, url).searchParams.get('id') ?? '';
    return /^(?:[1-9]\d*)$/.test(id) ? id : '';
  });
}
function capture(document: Document, url: string): Snapshot | undefined {
  let current: URL; try { current = new URL(url); } catch { return undefined; } if (current.pathname !== '/app/common/scripting/script.nl') return undefined;
  const form = one<HTMLFormElement>(document, 'form#scriptnote_main_form.uir-machine-form');
  const input = one<HTMLInputElement>(document, 'input#inpt_scriptnoterange_3[name="inpt_scriptnoterange"][role="combobox"]');
  const view = one<HTMLInputElement>(document, 'input#inpt_searchid_1[name="inpt_searchid"][role="combobox"]');
  const type = one<HTMLInputElement>(document, 'input#inpt_ScriptNote_TYPE_2[name="inpt_ScriptNote_TYPE"][role="combobox"]');
  if (!form || !input || !view || !type || ![input, view, type].every(control => publicFilterInput(form, control))) return;
  const filters = [optionalFilter(document, form, 'ScriptNote_DATEfrom'), optionalFilter(document, form, 'ScriptNote_DATEto')];
  const data = one<HTMLElement>(document, 'div#scriptnote__div.uir-machine-table-container');
  const table = one<HTMLTableElement>(document, 'table#scriptnote__tab.listtable.listborder.openList.uir-list-table');
  const parsed = range(input.value);
  const canonicalIds = table ? ids(table, url) : [];
  const headers = readHeaders(table);
  const live = captureScriptLogLiveActivity(document);
  const visibleContext = captureScriptLogVisibleContext(document, url);
  if (!form || !input || !view || !type || filters.length !== 2 || filters.some(filter => filter === undefined) || hasUnsupportedNativeInput(form) || !data || !table || !live || !visibleContext || visibleContext.isCurrent() !== true || live.read() !== 'stopped' || !isComputedVisible(form) || !isComputedVisible(input) || !isComputedVisible(view) || !isComputedVisible(type) || !isComputedVisible(data) || !isComputedVisible(table) || form.parentElement !== data.parentElement || !form.contains(input) || !form.contains(view) || !form.contains(type) || !data.contains(table) || input.disabled || input.readOnly || view.disabled || view.readOnly || type.disabled || type.readOnly || view.value !== 'System Server Script Log' || type.value !== '- All -' || !parsed || parsed[0] !== 1 || parsed[1] !== 25 || parsed[2] <= 25 || canonicalIds.length !== 25 || new Set(canonicalIds).size !== 25 || canonicalIds.some(id => !/^(?:[1-9]\d*)$/.test(id)) || headers.length !== 12) return undefined;
  return { document, visibleContext, live, form, input, data, table, label: input.value, total: parsed[2], ids: canonicalIds, headers, url, view, type, filters: filters as NativeFilter[] };
}
function current(snapshot: Snapshot, disposed: boolean): boolean {
  if (disposed || ![snapshot.input, snapshot.view, snapshot.type].every(control => publicFilterInput(snapshot.form, control))) return false;
  const doc = snapshot.document;
  return !hasUnsupportedNativeInput(snapshot.form) && filtersCurrent(doc, snapshot.form, snapshot.filters)
    && doc.defaultView?.location.href === snapshot.url && snapshot.visibleContext.isCurrent() && snapshot.live.read() === 'stopped'
    && one(doc, 'form#scriptnote_main_form.uir-machine-form') === snapshot.form
    && one(doc, 'input#inpt_scriptnoterange_3[name="inpt_scriptnoterange"][role="combobox"]') === snapshot.input
    && one(doc, 'input#inpt_searchid_1[name="inpt_searchid"][role="combobox"]') === snapshot.view
    && one(doc, 'input#inpt_ScriptNote_TYPE_2[name="inpt_ScriptNote_TYPE"][role="combobox"]') === snapshot.type
    && one(doc, 'div#scriptnote__div.uir-machine-table-container') === snapshot.data
    && one(doc, 'table#scriptnote__tab.listtable.listborder.openList.uir-list-table') === snapshot.table
    && isComputedVisible(snapshot.form) && isComputedVisible(snapshot.data) && isComputedVisible(snapshot.table)
    && snapshot.form.isConnected && snapshot.input.isConnected && snapshot.data.isConnected && snapshot.table.isConnected
    && snapshot.form.parentElement === snapshot.data.parentElement && snapshot.data.contains(snapshot.table)
    && snapshot.view.value === 'System Server Script Log' && snapshot.type.value === '- All -'
    && readHeaders(snapshot.table).join('\u0000') === snapshot.headers.join('\u0000');
}
function baselineCurrent(snapshot: Snapshot, disposed: boolean): boolean { return current(snapshot, disposed) && snapshot.input.value === snapshot.label && ids(snapshot.table, snapshot.url).join('\u0000') === snapshot.ids.join('\u0000'); }
function acknowledged(snapshot: Snapshot, disposed: boolean): boolean { const next = range(snapshot.input.value); const now = ids(snapshot.table, snapshot.url); const count = Math.min(25, snapshot.total - 25); return current(snapshot, disposed) && Boolean(next && next[0] === 26 && next[1] === 25 + count && next[2] === snapshot.total && now.length === count && new Set(now).size === count && now.every(id => /^(?:[1-9]\d*)$/.test(id)) && !now.some(id => snapshot.ids.includes(id))); }
export function mountScriptNoteRangeProbe(document: Document, url: string): (() => void) | undefined {
  const snapshot = capture(document, url); if (!snapshot) return undefined;
  let disposed = false; let active = false; let terminal = false; let activeIntent: Awaited<ReturnType<typeof authorizeHighRiskDelegation>> | undefined; let stop: (() => void) | undefined; let timer: number | undefined; let ui: ScriptNoteRangeProbeUi | undefined;
  const release = () => { stop?.(); stop = undefined; if (timer !== undefined) document.defaultView?.clearTimeout(timer); timer = undefined; };
  const finish = async (intent: Awaited<ReturnType<typeof beginHighRiskAction>>, status: 'success' | 'blocked' | 'timeout', result: string) => {
    if (terminal) return;
    terminal = true; release();
    try { await completeHighRiskAction(intent, { status, result }); }
    catch { if (!disposed) ui?.setTerminal(t('scriptNoteRangeProbeAuditUnresolved', 'Audit completion unresolved; this probe remains locked.')); return; }
    active = false; activeIntent = undefined;
    if (!disposed) ui?.setTerminal(status === 'success'
      ? t('scriptNoteRangeProbeAcknowledged', 'Native page change confirmed. This test is complete.')
      : status === 'timeout'
        ? t('scriptNoteRangeProbeTimedOut', 'No native confirmation received. No retry will run.')
        : t('scriptNoteRangeProbeBlocked', 'The test stopped because its context changed or was unavailable. No retry will run.'));
  };
  const run = () => { void (async () => {
    if (terminal || active || !baselineCurrent(snapshot, disposed)) return; active = true; ui?.setBusy(true, t('scriptNoteRangeProbeBusy', 'Recording intent…'));
    const payload = { filters: snapshot.filters.map(filter => [filter.id, filter.value]), headers: snapshot.headers, ids: snapshot.ids, label: snapshot.label, total: snapshot.total }; let intent;
    try { intent = await beginHighRiskAction({ actionId: ACTION_ID, featureId: FEATURE_ID, operation: 'sessionAutomation', riskLevel: 'session', pageUrl: url, targetUrl: url, target: 'scriptnote-range:next', safeguards: { backup: { hash: 'not-applicable', state: 'not-applicable' }, dryRun: false, payload: { hash: sha256JsonAuditHash(payload), marker: 'scriptnote-range-next' } } }); } catch { active = false; ui?.setBusy(false, t('scriptNoteRangeProbeAuditFailed', 'Audit unavailable; no native action ran.')); return; }
    if (!baselineCurrent(snapshot, disposed)) { await finish(intent, 'blocked', 'Probe target changed before delegation.'); return; }
    const authorized = await authorizeHighRiskDelegation(intent).catch(() => undefined); if (!authorized) { await finish(intent, 'blocked', 'Probe delegation was not authorized.'); return; } if (!baselineCurrent(snapshot, disposed)) { await finish(authorized, 'blocked', 'Probe target changed after delegation.'); return; } activeIntent = authorized;
    const KeyEvent = snapshot.input.ownerDocument.defaultView?.KeyboardEvent; if (!KeyEvent) { await finish(authorized, 'blocked', 'Native keyboard constructor unavailable.'); return; }
    try { snapshot.input.dispatchEvent(new KeyEvent('keydown', { key: 'ArrowDown', bubbles: true })); } catch { await finish(authorized, 'blocked', 'ArrowDown dispatch failed.'); return; } if (!current(snapshot, disposed)) { await finish(authorized, 'blocked', 'Probe target changed after ArrowDown.'); return; }
    try { snapshot.input.dispatchEvent(new KeyEvent('keydown', { key: 'Enter', bubbles: true })); } catch { await finish(authorized, 'blocked', 'Enter dispatch failed.'); return; } ui?.setBusy(true, t('scriptNoteRangeProbePending', 'Awaiting native acknowledgement.'));
    const check = () => { if (!current(snapshot, disposed)) void finish(authorized, 'blocked', 'Probe context drifted; no acknowledgement accepted.'); else if (acknowledged(snapshot, disposed)) void finish(authorized, 'success', 'Native range data acknowledged once.'); };
    try { stop = subscribeDomMutations(`script-note-range-probe-${Date.now()}`, check, snapshot.data); timer = document.defaultView?.setTimeout(() => { if (active) void finish(authorized, 'timeout', 'Native range acknowledgement timed out.'); }, WAIT_MS); } catch { await finish(authorized, 'blocked', 'Acknowledgement observer could not start.'); return; } check();
  })(); };
  ui = mountScriptNoteRangeProbeUi(snapshot.data, run); return () => { disposed = true; release(); if (activeIntent) void finish(activeIntent, 'blocked', 'Probe cancelled by lifecycle cleanup.'); ui?.dispose(); };
}
