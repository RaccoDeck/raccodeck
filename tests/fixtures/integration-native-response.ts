// Independently authored structural fixture based on owner-supplied native HTML.
// No account values, hidden inputs, assets, handlers or server implementation copied.
export const nativeLogHeaders: Record<string, string[]> = {
  mcpwslog: ['Time', 'Duration (Secs)', 'Status', 'User Email', 'HTTP Status Code', 'URL', 'Method', 'Name', 'Resource'],
  soaplog: ['Time', 'Duration (Secs)', 'Action', 'API Version', 'Status', 'User Email', 'Records Finished', 'Records Failed', 'Records Returned in Query', 'Request', 'Response'],
  restwslog: ['Time', 'Duration (Secs)', 'Status', 'User Email', 'Http Method', 'HTTP Status Code', 'URL', 'Request', 'Response'],
  restletlog: ['Time', 'Duration (Secs)', 'Action', 'Base Unit', 'Script ID', 'Deployment ID', 'Status', 'User Email'],
};

export function nativeLogTable(machine: string, rows: string[][] = []): string {
  const headers = nativeLogHeaders[machine];
  return `<table id="${machine}_splits" class="listtable listborder uir-list-table">
    <tr id="${machine}header" class="uir-machine-headerrow">${headers.map((label, index) =>
      `<td class="${index ? 'listheadertd' : 'listheadertdleft'} listheadertextb"><div><span>${label}</span></div></td>`).join('')}</tr>
    ${rows.length ? rows.map((row, index) => `<tr id="${machine}row${index}" class="uir-list-row-tr">${row.map((value) => `<td class="uir-list-row-cell listtext">${value}</td>`).join('')}</tr>`).join('')
      : `<tr class="uir-nodata-row"><td class="uir-nodata-cell listtexthl" colspan="${headers.length}">No records to show.</td></tr>`}
    </table>`;
}

export const nativeMcpRow = (page: number): string[] => [
  `2026-01-01 10:${String(page).padStart(2, '0')}`, '0.25', 'SUCCESS', 'fixture@example.test',
  '200', '/services/mcp', 'tools/call', `synthetic-tool-${page}`, 'synthetic-resource',
];

// These are data-protocol samples, not scripts to execute.
export function nativePageOptions(machine: string, pages: number[], selected?: number): string {
  return `var sel = parent.getFormElementViaFormName('${machine}_main_form', '${machine}range');
    disableSelect(sel, true, parent); deleteAllSelectOptions(sel);
    ${pages.map((page) => `addSelectOption(parent.document,sel,'Synthetic page ${page}','${page}',${page === selected},parent);`).join('\n')}
    disableSelect(sel, false, parent);`;
}

export function nativeBootstrap(pages = [0], selected = 0): string {
  return `<html><body>${nativeLogTable('mcpwslog', [nativeMcpRow(selected)])}
    ${['soaplog', 'restwslog', 'restletlog'].map((machine) => nativeLogTable(machine)).join('')}
    <script>function page_init() {
      ${nativePageOptions('mcpwslog', pages, selected)}
      ${['soaplog', 'restwslog', 'restletlog'].map((machine) => nativePageOptions(machine, [0])).join('\n')}
    }</script></body></html>`;
}
