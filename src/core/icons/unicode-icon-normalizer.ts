import type { IconName } from './icon-registry';
import { createSvgIcon } from './svg-icon';

const GLYPH_ICONS: ReadonlyArray<readonly [RegExp, IconName]> = [
  [/✅|✓|✔/gu, 'check'], [/✕|✖|×/gu, 'close'], [/⚠|⛔/gu, 'warning'], [/⏳|⌛/gu, 'spinner'],
  [/🔍|⌕/gu, 'search'], [/📋|⧉/gu, 'copy'], [/📥|💾/gu, 'download'], [/🗑️?/gu, 'trash'],
  [/👁️?/gu, 'eye'], [/🔗/gu, 'link'], [/🧭/gu, 'compass'], [/🚀/gu, 'rocket'], [/⚡/gu, 'bolt'],
  [/🏷️?/gu, 'tag'], [/📦/gu, 'package'], [/🌲/gu, 'tree'], [/⏱️?/gu, 'timer'], [/🎯/gu, 'target'],
  [/📂/gu, 'folder'], [/🕸️?/gu, 'route'], [/📡/gu, 'activity'], [/📑/gu, 'file-diff'],
  [/⭐|★/gu, 'star-filled'], [/☆/gu, 'star'],
];

function isIgnoredEditorNode(node: Node | null): boolean {
  if (!node) return false;
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return Boolean(element?.closest('.cm-editor, .cm-scroller, .cm-content, .CodeMirror, [data-widget="Code"]'));
}

function isRaccoDeckElement(element: Element | null): boolean {
  if (!element || isIgnoredEditorNode(element)) return false;
  for (let current: Element | null = element; current; current = current.parentElement) {
    if ((current.getAttribute('id') ?? '').startsWith('nsp-') || Array.from(current.classList).some((name) => name.startsWith('nsp-'))) return true;
    if (Array.from(current.attributes).some((attribute) => attribute.name.startsWith('data-nsp-'))) return true;
  }
  return false;
}

/**
 * The page-level observer sees every Redwood mutation.  Never walk a native
 * subtree merely to discover that none of it belongs to RaccoDeck: large
 * record forms can otherwise turn routine NetSuite rendering into repeated
 * full-tree text scans.
 */
function isRaccoDeckSubtree(element: Element): boolean {
  return isRaccoDeckElement(element)
    || element.querySelector('[id^="nsp-"], [class*="nsp-"], [data-nsp-]') !== null;
}

function normalizeTextNode(node: Text): void {
  if (!node.parentElement || isIgnoredEditorNode(node) || !isRaccoDeckElement(node.parentElement)) return;
  const source = node.data;
  const contextualIcon = /\bTSV\b/i.test(source) ? 'file-tsv'
    : /\bCSV\b/i.test(source) ? 'file-csv'
      : /\b(?:Excel|XLSX?)\b/i.test(source) ? 'file-excel'
        : /\bDiff\b/i.test(source) ? 'file-diff'
          : /\b(?:Schema ERD|Query Generator)\b/i.test(source) ? 'database' : undefined;
  const matches: Array<{ icon: IconName; index: number; length: number }> = [];
  for (const [pattern, icon] of GLYPH_ICONS) {
    pattern.lastIndex = 0;
    for (const match of source.matchAll(pattern)) matches.push({ icon: contextualIcon ?? icon, index: match.index ?? 0, length: match[0].length });
  }
  matches.sort((left, right) => left.index - right.index || right.length - left.length);
  if (!matches.length) return;
  const selected = matches.filter((match, index) => index === 0 || match.index >= (matches[index - 1].index + matches[index - 1].length));
  const fragment = node.ownerDocument.createDocumentFragment();
  let offset = 0;
  for (const match of selected) {
    if (match.index > offset) fragment.append(node.ownerDocument.createTextNode(source.slice(offset, match.index)));
    fragment.append(createSvgIcon(node.ownerDocument, match.icon, { size: 16 }));
    offset = match.index + match.length;
  }
  if (offset < source.length) fragment.append(node.ownerDocument.createTextNode(source.slice(offset)));
  node.replaceWith(fragment);
}

export function normalizeRaccoDeckUnicodeIcons(root: ParentNode = document): void {
  if (isIgnoredEditorNode(root as Node)) return;
  const document = root.nodeType === Node.DOCUMENT_NODE ? root as Document : root.ownerDocument;
  if (!document) return;
  const scanRoot = root.nodeType === Node.DOCUMENT_NODE
    ? (document.body ?? document.documentElement)
    : root;
  const walker = document.createTreeWalker(scanRoot, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const textNode = walker.currentNode as Text;
    if (isIgnoredEditorNode(textNode)) continue;
    nodes.push(textNode);
  }
  nodes.forEach(normalizeTextNode);
}

export function observeRaccoDeckUnicodeIcons(root: Document = document): () => void {
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (isIgnoredEditorNode(record.target)) continue;
      if (record.type === 'characterData') {
        normalizeTextNode(record.target as Text);
        continue;
      }
      for (const node of Array.from(record.addedNodes)) {
        if (isIgnoredEditorNode(node)) continue;
        if (node.nodeType === Node.TEXT_NODE) normalizeTextNode(node as Text);
        else if (node.nodeType === Node.ELEMENT_NODE && isRaccoDeckSubtree(node as Element)) {
          normalizeRaccoDeckUnicodeIcons(node as Element);
        }
      }
    }
  });
  observer.observe(root.documentElement, { characterData: true, childList: true, subtree: true });
  return () => observer.disconnect();
}
