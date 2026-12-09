export interface DataTableOptions {
  caption?: string;
  className?: string;
  document?: Document;
}

export interface DataTableElements {
  body: HTMLTableSectionElement;
  header: HTMLTableSectionElement;
  table: HTMLTableElement;
}

export function createDataTable(headers: readonly string[], options: DataTableOptions = {}): DataTableElements {
  const ownerDocument = options.document ?? document;
  const table = ownerDocument.createElement('table');
  if (options.className) table.className = options.className;

  if (options.caption) {
    const caption = ownerDocument.createElement('caption');
    caption.textContent = options.caption;
    table.append(caption);
  }

  const header = ownerDocument.createElement('thead');
  const headerRow = ownerDocument.createElement('tr');
  for (const label of headers) {
    const cell = ownerDocument.createElement('th');
    cell.scope = 'col';
    if (label.trim()) {
      cell.textContent = label;
    } else {
      cell.setAttribute('aria-label', 'Actions');
    }
    headerRow.append(cell);
  }
  header.append(headerRow);

  const body = ownerDocument.createElement('tbody');
  table.append(header, body);

  return { body, header, table };
}
