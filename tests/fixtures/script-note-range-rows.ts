// Reduced public data with the twelve direct TD cells observed on Script1670.
// The View link is in the fifth native column; no production receiver is mocked.
export function scriptNoteFixtureRows(firstId: number, count = 25, firstLine = 26): string {
  return Array.from({ length: count }, (_, index) => {
    const cells = [String(firstLine + index), '', '', '',
      `<a href="/app/common/scripting/scriptnote.nl?id=${firstId + index}">View</a>`,
      '', 'Log', '', '', '', '', ''];
    return `<tr class="uir-list-row-tr">${cells.map(cell => `<td>${cell}</td>`).join('')}</tr>`;
  }).join('');
}
