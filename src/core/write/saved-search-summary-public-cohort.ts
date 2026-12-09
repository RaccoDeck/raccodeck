import { isComputedVisible } from '../dom/visible';
import { isNetSuiteHostname } from '../netsuite/hosts';
import { sha256Hex } from '../security/hash';

export type SummaryPublicCellValue = readonly [string, string | null, string];
export type SummaryPublicRowValue = readonly [string, number, string, boolean, readonly SummaryPublicCellValue[]];
export type SummaryPublicMatrix = readonly SummaryPublicRowValue[];
export interface SummaryPublicCell { readonly node: HTMLTableCellElement; readonly checks: readonly HTMLInputElement[]; readonly value: SummaryPublicCellValue }
export interface SummaryPublicRow { readonly node: HTMLTableRowElement; readonly id: string; readonly line: number; readonly key: string; readonly eligible: boolean; readonly cells: readonly SummaryPublicCell[] }
export interface SummaryPublicCohort {
  readonly document: Document; readonly root: HTMLElement; readonly url: string; readonly frame: Element | null;
  readonly form: HTMLFormElement; readonly table: HTMLTableElement; readonly rows: readonly SummaryPublicRow[];
  readonly matrix: SummaryPublicMatrix; readonly fingerprint: string; readonly cohortFingerprint: string;
}
const OWNED = '[id^="nsp-"],[data-nsp-injected],[data-nsp-shadow-surface],[data-nsp-placement-slot],[data-nsp-field-id-badge="1"],[data-nsp-overlay-portal],[data-nsp-workbench],[data-nsp-command-center]';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const normalize = (text: string) => text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
function visible(node: HTMLElement): boolean { return !node.closest(OWNED) && isComputedVisible(node); }
function available(node: HTMLElement): boolean {
  return visible(node) && !node.closest('[disabled],[readonly],[aria-disabled="true"]');
}
/** Walk only public text nodes. Never clone native markup or inspect input
 * values, including backing hidden controls and an already-active editor. */
function publicText(node: HTMLElement): string {
  let text = '', count = 0;
  const walk = (part: Node): void => {
    if (++count > 5000) throw Error('Public cell node bound exceeded');
    if (part.nodeType === 3) { text += part.textContent ?? ''; if (text.length > 10000) throw Error('Public cell text bound exceeded'); return; }
    if (part.nodeType !== 1) return;
    const element = part as HTMLElement;
    if (!visible(element) || /^(INPUT|SELECT|TEXTAREA|SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(element.tagName)) return;
    for (const child of element.childNodes) walk(child);
  };
  walk(node); return normalize(text);
}

export function captureSummaryPublicCohort(doc: Document): SummaryPublicCohort | undefined {
  try {
    const url = new URL(doc.location.href);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !isNetSuiteHostname(url.hostname)
      || url.pathname !== '/app/common/search/search.nl' || !doc.defaultView) return undefined;
    const forms = doc.querySelectorAll<HTMLFormElement>('form[id="returnfields_form"]');
    const tables = doc.querySelectorAll<HTMLTableElement>('table[id="returnfields_splits"]');
    if (forms.length !== 1 || tables.length !== 1) return undefined;
    const form = forms[0], table = tables[0];
    if (!form.isConnected || !table.isConnected || table.closest('form') !== form || !available(form) || !available(table)) return undefined;
    const nodes = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr[id^="returnfields_row_"]')).filter(row => row.closest('table') === table);
    if (!nodes.length || nodes.length > 500 || new Set(nodes.map(row => row.id)).size !== nodes.length) return undefined;
    const rows: SummaryPublicRow[] = [], matrix: SummaryPublicRowValue[] = [], seenKeys = new Set<string>();
    let bytes = 0;
    for (const node of nodes) {
      const line = Number(node.getAttribute('data-line-number')), key = node.getAttribute('data-line-id') ?? '';
      if (node.closest('form') !== form || node.closest(OWNED) || !Number.isInteger(line) || line < 1 || line > 500
        || node.getAttribute('data-line-number') !== String(line) || node.id !== `returnfields_row_${line}` || !UUID.test(key) || seenKeys.has(key)) return undefined;
      seenKeys.add(key);
      const cellNodes = Array.from(node.querySelectorAll<HTMLTableCellElement>('td')).filter(cell => cell.closest('tr') === node && cell.closest('table') === table);
      if (!cellNodes.length || cellNodes.length > 100) return undefined;
      const cells: SummaryPublicCell[] = [], cellKeys = new Set<string>();
      for (const [index, cell] of cellNodes.entries()) {
        const cellKey = cell.getAttribute('data-field-name') || `cell:${index}`;
        if (cellKeys.has(cellKey) || cell.closest(OWNED) || (cell.hasAttribute('form') && cell.getAttribute('form') !== form.id)) return undefined;
        cellKeys.add(cellKey);
        const displayed = visible(cell);
        const controls = Array.from(cell.querySelectorAll<HTMLElement>('input,select,textarea,[contenteditable]'));
        if (displayed && controls.some(control => visible(control)
          && !(control.tagName === 'INPUT' && /^(hidden|checkbox|radio)$/i.test(control.getAttribute('type') ?? 'text')))) return undefined;
        const checks = controls.filter((control): control is HTMLInputElement => displayed && control.tagName === 'INPUT'
          && /^(checkbox|radio)$/i.test(control.getAttribute('type') ?? '') && available(control));
        const value: SummaryPublicCellValue = Object.freeze([cellKey, displayed ? publicText(cell) : null,
          checks.map(control => `${control.type.toLowerCase()}:${control.checked ? '1' : '0'}`).join(',')]);
        bytes += JSON.stringify(value).length; if (bytes > 1_000_000) return undefined;
        cells.push(Object.freeze({ node: cell, checks: Object.freeze(checks), value }));
      }
      const field = cells.find(cell => cell.value[0] === 'rffield'), summary = cells.find(cell => cell.value[0] === 'rfsummary');
      if (!field || !summary) return undefined;
      const eligible = available(node) && available(field.node) && available(summary.node);
      rows.push(Object.freeze({ node, id: node.id, line, key, eligible, cells: Object.freeze(cells) }));
      matrix.push(Object.freeze([node.id, line, key, eligible, Object.freeze(cells.map(cell => cell.value))]));
    }
    const frame = doc.defaultView.frameElement;
    if (frame && (!frame.isConnected || !('contentDocument' in frame) || frame.contentDocument !== doc)) return undefined;
    const values = Object.freeze(matrix);
    return Object.freeze({ document: doc, root: doc.documentElement, url: doc.location.href, frame, form, table,
      rows: Object.freeze(rows), matrix: values, fingerprint: sha256Hex(JSON.stringify(values)),
      cohortFingerprint: sha256Hex(JSON.stringify(values.map(row => [row[0], row[1], row[2], row[3], row[4].map(cell => cell[0])]))),
    });
  } catch { return undefined; }
}

export function sameSummaryPublicReferences(before: SummaryPublicCohort | undefined, after: SummaryPublicCohort | undefined): boolean {
  return Boolean(before && after && before.document === after.document && before.root === after.root && before.url === after.url
    && before.frame === after.frame && before.form === after.form && before.table === after.table && before.fingerprint === after.fingerprint
    && before.rows.length === after.rows.length && before.rows.every((row, index) => {
      const next = after.rows[index];
      return row.node === next.node && row.cells.length === next.cells.length && row.cells.every((cell, column) => cell.node === next.cells[column].node
        && cell.checks.length === next.cells[column].checks.length && cell.checks.every((check, i) => check === next.cells[column].checks[i]));
    }));
}

export function expectedSummaryPublicMatrix(before: SummaryPublicCohort, key: string, label: '' | 'Group'): SummaryPublicMatrix | undefined {
  if (!before.rows.some(row => row.key === key && row.eligible)) return undefined;
  return Object.freeze(before.matrix.map(row => row[2] !== key ? row : Object.freeze([row[0], row[1], row[2], row[3],
    Object.freeze(row[4].map(cell => cell[0] !== 'rfsummary' ? cell : Object.freeze([cell[0], label, cell[2]] as const))),
  ] as const)));
}
