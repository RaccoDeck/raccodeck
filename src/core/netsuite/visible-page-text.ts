const DEFAULT_NODE_LIMIT = 20_000;
const DEFAULT_CHARACTER_LIMIT = 40_000;
const NON_CONTENT_SELECTOR = [
  'script',
  'style',
  'noscript',
  'template',
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[data-nsp-injected]',
  '[data-nsp-shadow-surface]',
  '[id^="nsp-"]',
].join(', ');

export interface VisiblePageTextOptions {
  characterLimit?: number;
  nodeLimit?: number;
  /** Caller-owned structural data regions to omit, e.g. tables when detecting a page notice. */
  excludeSelector?: string;
}

function ownerDocument(root: ParentNode): Document | undefined {
  return root.nodeType === 9 ? root as Document : root.ownerDocument ?? undefined;
}

function traversalRoot(root: ParentNode, doc: Document): Node {
  if (root.nodeType !== 9) return root as Node;
  return doc.body ?? doc.documentElement;
}

function isVisibleContentElement(element: HTMLElement): boolean {
  if (element.closest(NON_CONTENT_SELECTOR)) return false;
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    if (/display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)/i.test(current.getAttribute('style') ?? '')) {
      return false;
    }
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') {
      return false;
    }
  }
  return true;
}

export function collectBoundedVisiblePageText(
  root: ParentNode,
  options: VisiblePageTextOptions = {},
): string {
  const doc = ownerDocument(root);
  if (!doc) return '';
  const nodeLimit = Math.max(1, Math.floor(options.nodeLimit ?? DEFAULT_NODE_LIMIT));
  const characterLimit = Math.max(1, Math.floor(options.characterLimit ?? DEFAULT_CHARACTER_LIMIT));
  const start = traversalRoot(root, doc);
  const excluded = options.excludeSelector ? `${NON_CONTENT_SELECTOR}, ${options.excludeSelector}` : NON_CONTENT_SELECTOR;
  if (start.nodeType === 1 && (start as Element).closest(excluded)) return '';
  const walker = doc.createTreeWalker(start, 1 | 4, {
    acceptNode(node) {
      // Reject owned/non-content subtrees before they can exhaust the native text budget.
      if (node.nodeType === 1) return (node as Element).matches(excluded) ? 2 : 3;
      return 1;
    },
  });
  const parts: string[] = [];
  let inspectedNodeCount = 0;
  let collectedLength = 0;
  for (
    let node = walker.nextNode();
    node && inspectedNodeCount < nodeLimit && collectedLength < characterLimit;
    node = walker.nextNode()
  ) {
    inspectedNodeCount += 1;
    const parent = node.parentElement;
    const part = (node.nodeValue ?? '').trim().replace(/\s+/g, ' ');
    if (!parent || !part || !isVisibleContentElement(parent)) continue;
    const remaining = characterLimit - collectedLength;
    const bounded = part.slice(0, remaining);
    if (!bounded) break;
    parts.push(bounded);
    collectedLength += bounded.length + 1;
  }
  return parts.join(' ').slice(0, characterLimit);
}
