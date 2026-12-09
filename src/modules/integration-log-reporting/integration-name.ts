// Exact field conventions mirror core/netsuite/dom-fields.ts. The caller owns
// record-route validation and supplies the adapter's content or fetched document.
const NAME_VALUE_SELECTOR = '#name, #name_val, #name_display, input[name="name"], textarea[name="name"]';
const NAME_LABEL_SELECTOR = '#name_fs_lbl, #name_fs_lbl_uir_label, #name_lbl, #name_lbl_uir_label, '
  + 'label[for="name"], [data-ns-tooltip-field="name"], [data-field-id="name"], [data-fieldid="name"]';
const EXCLUDED_SELECTOR = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot], '
  + '[data-nsp-field-id-badge], [id^="nsp-"], [class^="nsp-"], [class*=" nsp-"], '
  + 'script, style, noscript, template, [hidden], [aria-hidden="true"]';
const LABEL_SELECTOR = 'label, .uir-label, .uir-field-label, [id$="_lbl"], [id$="_lbl_uir_label"], [id$="_fs_lbl_uir_label"]';
const MAX_CANDIDATES = 16;
const MAX_TEXT_NODES = 128;
const MAX_RAW_LENGTH = 2048;
const MAX_NAME_LENGTH = 512;

function isExcluded(element: Element): boolean {
  if (element.closest(EXCLUDED_SELECTOR)) return true;
  for (let current: Element | null = element; current; current = current.parentElement) {
    if (/display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)/i.test(current.getAttribute('style') || '')) return true;
  }
  return false;
}

function normalizeName(value: string): string | undefined {
  if (value.length > MAX_RAW_LENGTH) return undefined;
  const name = value.replace(/\s+/g, ' ').trim();
  return name && name.length <= MAX_NAME_LENGTH ? name : undefined;
}

function boundedFieldText(element: Element, omitLabels = true): string | undefined {
  let visited = 0;
  let value = '';
  let exceeded = false;
  const visit = (node: Node): void => {
    if (exceeded) return;
    if (node.nodeType === 1) {
      const child = node as Element;
      if (isExcluded(child) || child.matches('input, textarea, select, button')
        || (omitLabels && child.matches(LABEL_SELECTOR))) return;
    }
    if (++visited > MAX_TEXT_NODES) { exceeded = true; return; }
    if (node.nodeType === 3) {
      const text = node.nodeValue || '';
      if (value.length + text.length > MAX_RAW_LENGTH) { exceeded = true; return; }
      value += text;
    }
    for (let child = node.firstChild; child && !exceeded; child = child.nextSibling) visit(child);
  };
  visit(element);
  return exceeded ? undefined : normalizeName(value);
}

function readCandidate(element: Element): string | undefined {
  if (isExcluded(element)) return undefined;
  if (element.localName === 'input') {
    const input = element as HTMLInputElement;
    return input.type === 'text' ? normalizeName(input.value) : undefined;
  }
  if (element.localName === 'textarea') return normalizeName((element as HTMLTextAreaElement).value);
  return boundedFieldText(element);
}

function nativeCandidates(doc: Document, selector: string): Element[] | undefined {
  const candidates: Element[] = [];
  for (const candidate of doc.querySelectorAll(selector)) {
    if (isExcluded(candidate)) continue;
    candidates.push(candidate);
    if (candidates.length > MAX_CANDIDATES) return undefined;
  }
  return candidates;
}

/** Read only an unambiguous native integration Name field, never page headings. */
export function readIntegrationRecordName(doc: Document): string | undefined {
  const direct = nativeCandidates(doc, NAME_VALUE_SELECTOR);
  const wrappers = nativeCandidates(doc, '#name_fs');
  const labels = nativeCandidates(doc, NAME_LABEL_SELECTOR);
  if (!direct || !wrappers || !labels) return undefined;

  const candidates = [...direct];
  for (const wrapper of wrappers) {
    // A field wrapper can contain its own label; read only its displayed value.
    if (!direct.some((element) => wrapper.contains(element) && readCandidate(element))) candidates.push(wrapper);
  }
  if (!candidates.some((element) => readCandidate(element))) {
    for (const label of labels) {
      if (!/^(?:name|nom)\s*[:*]?$/i.test(boundedFieldText(label, false) || '')) continue;
      const wrapper = label.closest('.uir-field-wrapper');
      if (!wrapper) continue;
      const values = Array.from(wrapper.querySelectorAll('.uir-field, .inputreadonly'))
        .filter((element) => !isExcluded(element) && !element.contains(label));
      // An exact label in a shared row must not borrow a neighboring field.
      if (values.length !== 1) return undefined;
      candidates.push(values[0]);
    }
  }

  const values = candidates.map((element) => ({ element, name: readCandidate(element) }))
    .filter((candidate): candidate is { element: Element; name: string } => Boolean(candidate.name));
  if (!values.length || values.length > MAX_CANDIDATES) return undefined;
  if (new Set(values.map(({ name }) => name)).size !== 1) return undefined;
  if (new Set(values.map(({ element }) => element.closest('form'))).size !== 1) return undefined;
  return values[0].name;
}
