export type JsonTreeValue = null | boolean | number | string | JsonTreeValue[] | { [key: string]: JsonTreeValue };

export type JsonParseResult =
  | { data: JsonTreeValue; ok: true }
  | { error: string; ok: false };

export function parseJsonSafely(text: string): JsonParseResult {
  try {
    return { ok: true, data: JSON.parse(text) as JsonTreeValue };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Invalid JSON',
    };
  }
}

export function stringifyJsonPretty(value: JsonTreeValue): string {
  return JSON.stringify(value, null, 2);
}

function appendScalar(parent: HTMLElement, value: JsonTreeValue, ownerDocument: Document): void {
  const scalar = ownerDocument.createElement('span');
  scalar.className = 'nsp-json-scalar';
  scalar.textContent = JSON.stringify(value);
  parent.appendChild(scalar);
}

function appendNode(parent: HTMLElement, key: string | undefined, value: JsonTreeValue, ownerDocument: Document): void {
  const row = ownerDocument.createElement('div');
  row.style.marginLeft = key === undefined ? '0' : '12px';

  if (key !== undefined) {
    const keyElement = ownerDocument.createElement('strong');
    keyElement.textContent = key;
    row.append(keyElement, ownerDocument.createTextNode(': '));
  }

  if (value && typeof value === 'object') {
    const details = ownerDocument.createElement('details');
    details.open = true;
    const summary = ownerDocument.createElement('summary');
    summary.textContent = Array.isArray(value) ? `Array(${value.length})` : `Object(${Object.keys(value).length})`;
    details.appendChild(summary);

    if (Array.isArray(value)) {
      value.forEach((item, index) => appendNode(details, String(index), item, ownerDocument));
    } else {
      Object.entries(value).forEach(([childKey, childValue]) => appendNode(details, childKey, childValue, ownerDocument));
    }

    row.appendChild(details);
  } else {
    appendScalar(row, value, ownerDocument);
  }

  parent.appendChild(row);
}

export function renderJsonTree(value: JsonTreeValue, ownerDocument: Document = document): HTMLElement {
  const root = ownerDocument.createElement('div');
  root.dataset.nspJsonTree = '1';
  root.style.fontFamily = 'Consolas, Menlo, Monaco, monospace';
  root.style.fontSize = '12px';
  root.style.lineHeight = '1.45';
  appendNode(root, undefined, value, ownerDocument);
  return root;
}
