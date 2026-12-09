export type NativeMachineEnvelope = { status: 'absent' | 'invalid' } | {
  status: 'recognized'; rowsHtml: string; paginationSource: string;
};

const MACHINES = new Set(['soaplog', 'restwslog', 'restletlog', 'mcpwslog']);

function hasOnlyTrailingComments(source: string, start: number): boolean {
  for (let cursor = start; cursor < source.length;) {
    if (/\s/.test(source[cursor])) { cursor += 1; continue; }
    if (!source.startsWith('<!--', cursor)) return false;
    const end = source.indexOf('-->', cursor + 4);
    const nested = source.indexOf('<!--', cursor + 4);
    if (end < 0 || (nested >= 0 && nested < end)) return false;
    cursor = end + 3;
  }
  return true;
}

function hasNativeRowBody(rowsHtml: string, machine: string): boolean {
  const doc = new DOMParser().parseFromString('<table>' + rowsHtml + '</table>', 'text/html');
  const table = doc.body.firstElementChild;
  if (table?.localName !== 'table') return false;
  const hasOnlyChildren = (parent: Element, allowed: (child: Element) => boolean) => Array.from(parent.childNodes)
    .every((node) => node.nodeType === 8 || (node.nodeType === 3 && !node.textContent?.trim())
      || (node.nodeType === 1 && allowed(node as Element)));
  if (!hasOnlyChildren(doc.body, (child) => child === table)
    || !hasOnlyChildren(table, (child) => ['tbody', 'thead', 'tfoot'].includes(child.localName))) return false;
  const groups = Array.from(table.children);
  if (!groups.every((group) => hasOnlyChildren(group, (child) => child.localName === 'tr'))) return false;
  const rows = groups.flatMap((group) => Array.from(group.children));
  // A table wrapper or headers alone cannot prove empty native results. Require
  // a target data-row identity or the explicit native no-data marker. Schema
  // alignment and the no-data cell shape remain the report reader's contract.
  const dataRowId = new RegExp('^' + machine + 'row\\d+$');
  return rows.some((row) => dataRowId.test(row.id) || row.classList.contains('uir-nodata-row'));
}

/** Read the observed literal range envelope without executing its JavaScript prelude. */
export function readNativeMachineEnvelope(source: string, machine: string): NativeMachineEnvelope {
  if (!MACHINES.has(machine)) return { status: 'invalid' };
  const marker = /<\/?machine\b[^>]*>/gi;
  const opening = marker.exec(source);
  if (!opening) return /<\/?machine\b/i.test(source) ? { status: 'invalid' } : { status: 'absent' };
  const closing = marker.exec(source);
  // The observed range carries exactly one machine. Duplicate, nested, foreign
  // or modified envelopes cannot supply a schema or pagination for this target.
  if (!closing || !new RegExp('^<machine\\s+name\\s*=\\s*([\'"])' + machine + '\\1\\s*>$', 'i').test(opening[0])
    || !/^<\/machine\s*>$/i.test(closing[0])) return { status: 'invalid' };
  const start = opening.index;
  const contentStart = start + opening[0].length;
  const end = closing.index;
  // Native responses append timing/build comments. Drop these inert blocks;
  // executable code, tags, ordinary text and malformed comments remain invalid.
  if (!hasOnlyTrailingComments(source, end + closing[0].length)) return { status: 'invalid' };
  const rowsHtml = source.slice(contentStart, end);
  if (!hasNativeRowBody(rowsHtml, machine)) return { status: 'invalid' };
  return {
    status: 'recognized', rowsHtml, paginationSource: source.slice(0, start),
  };
}
