import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import {
  collectCodeBlockCandidates,
  type CodeBlockCandidate,
  type CodeBlockKind,
} from '../../core/netsuite/code-candidates';

const EDITOR_ATTACHED_ATTR = 'data-nsp-editor-attached';
const EDITOR_WRAPPER_ATTR = 'data-nsp-native-code-editor-wrapper';
const activeCleanups = new Set<() => void>();
let activeContentDocument: Document = typeof document !== 'undefined' ? document : (undefined as unknown as Document);

const SUPPORTED_EDITOR_KINDS = new Set<CodeBlockKind>([
  'json',
  'suitescript',
  'sql',
  'xml',
  'freemarker',
]);

export function isHighlightableCodeKind(kind: CodeBlockKind): boolean {
  return SUPPORTED_EDITOR_KINDS.has(kind);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function tokenize(text: string, kind: CodeBlockKind): string {
  let html = escapeHtml(text);
  if (kind === 'json' || kind === 'suitescript') {
    html = html.replace(/(&quot;[^&quot;\\]*(?:\\.[^&quot;\\]*)*&quot;|'[^'\\]*(?:\\.[^'\\]*)*')/g, '<span style="color: #032f62;">$1</span>');
    html = html.replace(/\b(true|false|null|return|var|let|const|function|if|else|for|while|try|catch|new|this)\b/g, '<span style="color: #d73a49; font-weight: bold;">$1</span>');
    html = html.replace(/\b(\d+(?:\.\d+)?)\b/g, '<span style="color: #005cc5;">$1</span>');
    html = html.replace(/(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/g, '<span style="color: #6a737d; font-style: italic;">$1</span>');
  } else if (kind === 'sql') {
    html = html.replace(/('[^'\\]*(?:\\.[^'\\]*)*')/g, '<span style="color: #032f62;">$1</span>');
    html = html.replace(/\b(SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|ON|GROUP BY|ORDER BY|WITH|AS|AND|OR|NOT|IN|IS|NULL)\b/ig, '<span style="color: #d73a49; font-weight: bold;">$1</span>');
    html = html.replace(/\b(\d+(?:\.\d+)?)\b/g, '<span style="color: #005cc5;">$1</span>');
  } else if (kind === 'xml') {
    html = html.replace(/(&lt;\/?)([a-zA-Z0-9:-]+)/g, '$1<span style="color: #22863a;">$2</span>');
    html = html.replace(/([a-zA-Z0-9:-]+)=(&quot;.*?&quot;|'.*?')/g, '<span style="color: #6f42c1;">$1</span>=<span style="color: #032f62;">$2</span>');
  } else if (kind === 'freemarker') {
    html = html.replace(/(&lt;#\/?[a-zA-Z0-9_-]+)/g, '<span style="color: #d73a49; font-weight: bold;">$1</span>');
    html = html.replace(/(\$\{[^}]+\})/g, '<span style="color: #6f42c1;">$1</span>');
  }

  if (html.endsWith('\n')) html += ' ';
  return html;
}

function restoreAttribute(element: Element, name: string, value: string | null): void {
  if (value === null) element.removeAttribute(name);
  else element.setAttribute(name, value);
}

const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';

export function overlayNativeCodeTextarea(
  candidate: CodeBlockCandidate,
  context?: FeatureContext,
): (() => void) | undefined {
  if (!candidate || !isHighlightableCodeKind(candidate.kind)) return undefined;

  const textarea = candidate.element as HTMLTextAreaElement;
  if (!textarea || textarea.tagName !== 'TEXTAREA' || textarea.hasAttribute(EDITOR_ATTACHED_ATTR)) return undefined;
  const originalParent = textarea.parentNode;
  if (!originalParent) return undefined;

  const originalNextSibling = textarea.nextSibling;
  const originalStyle = textarea.getAttribute('style');
  const originalAttachedValue = textarea.getAttribute(EDITOR_ATTACHED_ATTR);
  textarea.setAttribute(EDITOR_ATTACHED_ATTR, '1');

  const ownerDocument = textarea.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;
  const computed = ownerWindow.getComputedStyle(textarea);

  const container = ownerDocument.createElement('div');
  container.setAttribute(EDITOR_WRAPPER_ATTR, '1');
  container.style.position = 'relative';
  container.style.display = computed.display === 'inline' ? 'inline-block' : computed.display;
  container.style.verticalAlign = computed.verticalAlign;
  container.style.width = textarea.style.width || (computed.width !== 'auto' ? computed.width : '100%');
  container.style.height = textarea.style.height || (computed.height !== 'auto' ? computed.height : 'auto');
  container.style.margin = computed.margin;

  const styleId = 'data-nsp-native-code-editor-style';
  if (!ownerDocument.getElementById(styleId)) {
    const styleEl = ownerDocument.createElement('style');
    styleEl.id = styleId;
    styleEl.textContent = `
      [${EDITOR_WRAPPER_ATTR}="1"] textarea::selection {
        background-color: rgba(37, 99, 235, 0.25) !important;
        -webkit-text-fill-color: transparent !important;
        color: transparent !important;
      }
    `;
    (ownerDocument.head || ownerDocument.documentElement).appendChild(styleEl);
  }

  originalParent.insertBefore(container, textarea);
  container.appendChild(textarea);

  const pre = ownerDocument.createElement('pre');
  const code = ownerDocument.createElement('code');
  pre.appendChild(code);
  container.appendChild(pre);

  const fontSize = computed.fontSize || '13px';
  const lineHeight = computed.lineHeight === 'normal' ? '1.4' : computed.lineHeight;

  pre.style.position = 'absolute';
  pre.style.top = '0';
  pre.style.left = '0';
  pre.style.width = '100%';
  pre.style.height = '100%';
  pre.style.margin = '0';
  pre.style.boxSizing = computed.boxSizing || 'border-box';
  pre.style.paddingTop = computed.paddingTop;
  pre.style.paddingRight = computed.paddingRight;
  pre.style.paddingBottom = computed.paddingBottom;
  pre.style.paddingLeft = computed.paddingLeft;
  pre.style.borderTopWidth = computed.borderTopWidth;
  pre.style.borderRightWidth = computed.borderRightWidth;
  pre.style.borderBottomWidth = computed.borderBottomWidth;
  pre.style.borderLeftWidth = computed.borderLeftWidth;
  pre.style.borderStyle = computed.borderStyle;
  pre.style.borderColor = 'transparent';
  pre.style.fontFamily = MONO_FONT;
  pre.style.fontSize = fontSize;
  pre.style.lineHeight = lineHeight;
  pre.style.letterSpacing = computed.letterSpacing;
  pre.style.wordSpacing = computed.wordSpacing;
  pre.style.whiteSpace = 'pre-wrap';
  pre.style.wordWrap = 'break-word';
  pre.style.overflowWrap = 'break-word';
  pre.style.wordBreak = 'break-word';
  pre.style.tabSize = '2';
  pre.style.overflow = 'hidden';
  pre.style.pointerEvents = 'none';
  pre.style.backgroundColor = '#f6f8fa';
  pre.style.color = '#24292e';
  pre.style.zIndex = '1';

  code.style.fontFamily = 'inherit';
  code.style.fontSize = 'inherit';
  code.style.lineHeight = 'inherit';
  code.style.letterSpacing = 'inherit';
  code.style.wordSpacing = 'inherit';
  code.style.whiteSpace = 'inherit';

  textarea.style.setProperty('position', 'relative', 'important');
  textarea.style.setProperty('z-index', '2', 'important');
  textarea.style.setProperty('margin', '0', 'important');
  textarea.style.setProperty('font-family', MONO_FONT, 'important');
  textarea.style.setProperty('font-size', fontSize, 'important');
  textarea.style.setProperty('line-height', lineHeight, 'important');
  textarea.style.setProperty('letter-spacing', computed.letterSpacing, 'important');
  textarea.style.setProperty('word-spacing', computed.wordSpacing, 'important');
  textarea.style.setProperty('white-space', 'pre-wrap', 'important');
  textarea.style.setProperty('word-wrap', 'break-word', 'important');
  textarea.style.setProperty('overflow-wrap', 'break-word', 'important');
  textarea.style.setProperty('word-break', 'break-word', 'important');
  textarea.style.setProperty('tab-size', '2', 'important');
  textarea.style.setProperty('color', 'transparent', 'important');
  textarea.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
  textarea.style.setProperty('caret-color', '#000', 'important');
  textarea.style.setProperty('background-color', 'transparent', 'important');

  const syncScrollbarCompensation = (): void => {
    const borderLeft = parseFloat(computed.borderLeftWidth) || 0;
    const borderRight = parseFloat(computed.borderRightWidth) || 0;
    const scrollbarWidth = Math.max(0, textarea.offsetWidth - borderLeft - borderRight - textarea.clientWidth);
    const basePaddingRight = parseFloat(computed.paddingRight) || 0;
    pre.style.paddingRight = `${basePaddingRight + scrollbarWidth}px`;
  };

  const update = (): void => {
    code.innerHTML = tokenize(textarea.value, candidate.kind);
    syncScrollbarCompensation();
  };
  const syncScroll = (): void => {
    pre.scrollTop = textarea.scrollTop;
    pre.scrollLeft = textarea.scrollLeft;
  };

  let resizeObserver: ResizeObserver | undefined;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      container.style.width = `${textarea.offsetWidth}px`;
      container.style.height = `${textarea.offsetHeight}px`;
      syncScrollbarCompensation();
    });
    resizeObserver.observe(textarea);
  }

  textarea.addEventListener('input', update);
  textarea.addEventListener('scroll', syncScroll);
  update();

  let cleaned = false;
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    resizeObserver?.disconnect();
    textarea.removeEventListener('input', update);
    textarea.removeEventListener('scroll', syncScroll);
    const fallbackParent = container.parentNode;
    if (originalParent.isConnected) {
      const reference = originalNextSibling?.parentNode === originalParent ? originalNextSibling : null;
      originalParent.insertBefore(textarea, reference);
    } else if (fallbackParent) {
      fallbackParent.insertBefore(textarea, container);
    }
    container.remove();
    restoreAttribute(textarea, 'style', originalStyle);
    restoreAttribute(textarea, EDITOR_ATTACHED_ATTR, originalAttachedValue);
    activeCleanups.delete(cleanup);
  };
  activeCleanups.add(cleanup);
  context?.scope?.add(cleanup);
  return cleanup;
}

export function cleanupNativeCodeEditor(ownerDocument: Document = activeContentDocument): void {
  for (const cleanup of Array.from(activeCleanups)) cleanup();
  ownerDocument.querySelectorAll(`[${EDITOR_WRAPPER_ATTR}="1"]`).forEach((wrapper) => wrapper.remove());
}

function mountNativeCodeEditor(context: FeatureContext): void {
  cleanupNativeCodeEditor();
  activeContentDocument = context.uiAdapter?.contentDocument ?? document;
  const candidates = collectCodeBlockCandidates(activeContentDocument)
    .filter((candidate) => candidate.source === 'textarea' && isHighlightableCodeKind(candidate.kind));
  for (const candidate of candidates) overlayNativeCodeTextarea(candidate, context);
}

const entry: FeatureEntry = {
  onEnable(context) {
    mountNativeCodeEditor(context);
  },
  onDisable() {
    cleanupNativeCodeEditor();
  },
  onPageLoad(context) {
    mountNativeCodeEditor(context);
  },
};

export default entry;

