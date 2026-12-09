import type { PdfFormatResult } from './module.entry';

const MAX_SOURCE_LENGTH = 500_000;
const MAX_ELEMENTS = 20_000;
const MAX_DEPTH = 128;
const MAX_OUTPUT_LENGTH = 2_000_000;
const XML_SPACE = /^[\t\r\n ]*$/;
const XML_NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*/;

interface SourceElement {
  name: string;
  start: number;
  openEnd: number;
  closeStart: number;
  end: number;
  preserveSpace: boolean;
  children: SourceElement[];
}

// Only these BFO structural containers admit added element-only indentation.
// Text-bearing and unknown elements are preserved as exact source slices.
const STRUCTURAL_CHILDREN: Readonly<Record<string, ReadonlySet<string>>> = {
  pdf: new Set(['head', 'body']),
  head: new Set(['style', 'link', 'meta', 'macrolist']),
  body: new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'hr', 'div', 'pre']),
  table: new Set(['thead', 'tbody', 'tfoot', 'tr']),
  thead: new Set(['tr']),
  tbody: new Set(['tr']),
  tfoot: new Set(['tr']),
  tr: new Set(['td', 'th']),
  macrolist: new Set(['macro']),
};
const KNOWN_ELEMENTS = new Set([
  ...Object.keys(STRUCTURAL_CHILDREN),
  ...Object.values(STRUCTURAL_CHILDREN).flatMap((children) => Array.from(children)),
  'b', 'i', 'u', 'strong', 'em', 'span', 'br', 'a', 'img',
]);

function unchanged(source: string, warning: string): PdfFormatResult {
  return { original: source, formatted: source, linesChanged: 0, isValidXml: false, syntaxWarnings: [warning] };
}

function isXmlCodePoint(value: number): boolean {
  return value === 9 || value === 10 || value === 13 || (value >= 0x20 && value <= 0xd7ff)
    || (value >= 0xe000 && value <= 0xfffd) || (value >= 0x10000 && value <= 0x10ffff);
}

function containsInvalidXmlCharacters(source: string): boolean {
  for (const character of source) {
    if (!isXmlCodePoint(character.codePointAt(0)!)) return true;
  }
  return false;
}

function hasUnsupportedEntity(source: string): boolean {
  let offset = source.indexOf('&');
  while (offset !== -1) {
    const end = source.indexOf(';', offset + 1);
    if (end === -1 || end - offset > 32) return true;
    const entity = source.slice(offset + 1, end);
    if (!['amp', 'lt', 'gt', 'quot', 'apos'].includes(entity)) {
      const numeric = /^#(?:[0-9]+|x[0-9A-Fa-f]+)$/.test(entity);
      const value = entity.startsWith('#x') ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      if (!numeric || !Number.isSafeInteger(value) || !isXmlCodePoint(value)) return true;
    }
    offset = source.indexOf('&', end + 1);
  }
  return false;
}

function readOpeningTag(raw: string): { name: string; preserveSpace: boolean } | undefined {
  const content = raw.slice(1, raw.endsWith('/>') ? -2 : -1);
  const nameMatch = XML_NAME.exec(content);
  if (!nameMatch) return undefined;
  const name = nameMatch[0];
  const attributes = new Set<string>();
  let offset = name.length;
  let preserveSpace = false;
  while (offset < content.length) {
    const whitespace = /^[\t\r\n ]+/.exec(content.slice(offset));
    if (!whitespace) return undefined;
    offset += whitespace[0].length;
    if (offset === content.length) break;
    const attribute = XML_NAME.exec(content.slice(offset));
    if (!attribute || attributes.has(attribute[0])) return undefined;
    attributes.add(attribute[0]);
    offset += attribute[0].length;
    while (/[\t\r\n ]/.test(content[offset] ?? '') && offset < content.length) offset++;
    if (content[offset++] !== '=') return undefined;
    while (/[\t\r\n ]/.test(content[offset] ?? '') && offset < content.length) offset++;
    const quote = content[offset++];
    if (quote !== '"' && quote !== "'") return undefined;
    const end = content.indexOf(quote, offset);
    if (end === -1) return undefined;
    const value = content.slice(offset, end);
    if (value.includes('<')) return undefined;
    // Even an unknown xml:space value must not permit whitespace insertion.
    if (attribute[0] === 'xml:space') preserveSpace = true;
    offset = end + 1;
  }
  return { name, preserveSpace };
}

function readElements(source: string): { root?: SourceElement; warning?: string } {
  const stack: SourceElement[] = [];
  let root: SourceElement | undefined;
  let offset = 0;
  let elementCount = 0;
  while (offset < source.length) {
    const start = source.indexOf('<', offset);
    const textEnd = start === -1 ? source.length : start;
    if (!stack.length && !XML_SPACE.test(source.slice(offset, textEnd))) return { warning: 'Unexpected text outside the XML root; source preserved.' };
    if (start === -1) break;
    let quote = '';
    let end = start + 1;
    for (; end < source.length; end++) {
      const character = source[end];
      if (quote) {
        if (character === quote) quote = '';
      } else if (character === '"' || character === "'") {
        quote = character;
      } else if (character === '>') {
        break;
      } else if (character === '<') {
        return { warning: 'Malformed XML delimiter; source preserved.' };
      }
    }
    if (end === source.length || quote) return { warning: 'Truncated XML tag or quoted attribute; source preserved.' };
    const raw = source.slice(start, end + 1);
    if (raw.startsWith('</')) {
      const closing = /^<\/([A-Za-z_][A-Za-z0-9_.:-]*)[\t\r\n ]*>$/.exec(raw);
      const opened = stack.pop();
      if (!closing || !opened || closing[1] !== opened.name) return { warning: 'Unbalanced or mismatched XML tags; source preserved.' };
      opened.closeStart = start;
      opened.end = end + 1;
    } else {
      const opening = readOpeningTag(raw);
      if (!opening) return { warning: 'Unsupported or malformed XML attributes; source preserved.' };
      if (!KNOWN_ELEMENTS.has(opening.name)) return { warning: 'Unknown XML element is outside the conservative PDF formatting subset; source preserved and unverified.' };
      if (++elementCount > MAX_ELEMENTS) return { warning: 'XML element count exceeds the formatting limit; source preserved.' };
      const element: SourceElement = {
        ...opening, start, openEnd: end + 1, closeStart: end + 1, end: end + 1, children: [],
      };
      const parent = stack[stack.length - 1];
      if (parent) parent.children.push(element);
      else if (root) return { warning: 'Multiple XML roots; source preserved.' };
      else root = element;
      if (!raw.endsWith('/>')) {
        if (stack.length >= MAX_DEPTH) return { warning: 'XML nesting exceeds the formatting limit; source preserved.' };
        stack.push(element);
      }
    }
    offset = end + 1;
  }
  if (stack.length) return { warning: 'Unbalanced or truncated XML source; source preserved.' };
  return root ? { root } : { warning: 'No XML root was found; source remains unverified.' };
}

function hasParserError(parsed: Document): boolean {
  return !parsed.documentElement || Array.from(parsed.getElementsByTagName('*'))
    .some((element) => element.localName.toLowerCase() === 'parsererror');
}

function independentXmlValidation(source: string): 'valid' | 'invalid' | 'unverified' {
  if (typeof DOMParser === 'undefined') return 'unverified';
  try {
    const parser = new DOMParser();
    if (hasParserError(parser.parseFromString(source, 'application/xml'))) return 'invalid';
    // A permissive DOM implementation cannot support a positive XML badge.
    const invalidProbes = ['<root><broken></root>', '<root a=unquoted/>', '<root>&missing;</root>', '<root/><root/>'];
    if (invalidProbes.some((probe) => !hasParserError(parser.parseFromString(probe, 'application/xml')))) return 'unverified';
    if (hasParserError(parser.parseFromString('<root a="valid"><child /></root>', 'application/xml'))) return 'unverified';
    return 'valid';
  } catch {
    return 'unverified';
  }
}

function indentElement(source: string, element: SourceElement, size: number, depth: number): string {
  const raw = source.slice(element.start, element.end);
  const allowed = STRUCTURAL_CHILDREN[element.name];
  if (!allowed || element.preserveSpace || !element.children.length) return raw;
  let cursor = element.openEnd;
  for (const child of element.children) {
    // Existing whitespace is source content, not disposable formatting.
    if (child.start !== cursor || !allowed.has(child.name)) return raw;
    cursor = child.end;
  }
  if (cursor !== element.closeStart) return raw;
  const childIndent = ' '.repeat(size * (depth + 1));
  const ownIndent = ' '.repeat(size * depth);
  return source.slice(element.start, element.openEnd)
    + element.children.map((child) => '\n' + childIndent + indentElement(source, child, size, depth + 1)).join('')
    + '\n' + ownIndent + source.slice(element.closeStart, element.end);
}

export function formatPreservedPdfSource(source: string, indentSize: number): PdfFormatResult {
  if (!Number.isInteger(indentSize) || indentSize < 0 || indentSize > 8) return unchanged(source, 'Unsupported indentation: use an integer from 0 to 8; source preserved.');
  if (source.length > MAX_SOURCE_LENGTH) return unchanged(source, 'Source length exceeds the formatting limit; source preserved.');
  if (XML_SPACE.test(source)) return unchanged(source, 'Empty source remains unverified; source preserved.');
  if (/<\/?[#@]|\$\{|#\{|\[(?:\/?[#@]|=)/.test(source)) return unchanged(source, 'FreeMarker source is not independently verified XML; source preserved.');
  if (source.includes('<!--')) return unchanged(source, 'XML comment formatting is unsupported; source preserved and unverified.');
  if (source.includes('<![CDATA[')) return unchanged(source, 'CDATA formatting is unsupported; source preserved and unverified.');
  if (source.includes(']]>')) return unchanged(source, 'Unexpected CDATA terminator in XML text; source preserved.');
  if (source.includes('<!') || source.includes('<?')) return unchanged(source, 'XML declaration or processing-instruction formatting is unsupported; source preserved and unverified.');
  if (containsInvalidXmlCharacters(source)) return unchanged(source, 'Invalid XML character or lone surrogate; source preserved.');
  if (hasUnsupportedEntity(source)) return unchanged(source, 'Unknown or invalid XML entity; source preserved.');
  const structure = readElements(source);
  if (!structure.root) return unchanged(source, structure.warning ?? 'XML structure is unverified; source preserved.');
  if (structure.root.name !== 'pdf') return unchanged(source, 'Unknown XML root is outside the PDF formatting subset; source preserved and unverified.');
  const originalValidation = independentXmlValidation(source);
  if (originalValidation === 'invalid') return unchanged(source, 'Independent XML validation failed; source preserved.');
  const root = structure.root;
  const formatted = source.slice(0, root.start) + indentElement(source, root, indentSize, 0) + source.slice(root.end);
  if (formatted.length > MAX_OUTPUT_LENGTH) return unchanged(source, 'Formatted output exceeds the formatting limit; source preserved.');
  const formattedValidation = independentXmlValidation(formatted);
  if (formattedValidation === 'invalid') return unchanged(source, 'Independent XML validation of formatted output failed; source preserved.');
  const isValidXml = originalValidation === 'valid' && formattedValidation === 'valid';
  const originalLines = source.split('\n');
  const newLines = formatted.split('\n');
  let linesChanged = Math.abs(originalLines.length - newLines.length);
  for (let index = 0; index < Math.min(originalLines.length, newLines.length); index++) {
    if (originalLines[index] !== newLines[index]) linesChanged++;
  }
  return {
    original: source, formatted, linesChanged, isValidXml,
    syntaxWarnings: isValidXml ? [] : ['Strict independent XML validation is unavailable; formatted source remains unverified.'],
  };
}
