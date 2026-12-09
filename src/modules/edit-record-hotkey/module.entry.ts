import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { matchesPlainShortcut } from '../../core/dom/keyboard';

let installed = false;
let shortcutKey = 'e';
let activeContentDocument: Document = document;
let activeUrl = location.href;

function isEditMode(urlLike: string): boolean {
  try {
    return new URL(urlLike).searchParams.get('e')?.toUpperCase() === 'T';
  } catch {
    return false;
  }
}

function isUsableButton(element: HTMLElement): boolean {
  if (element.matches('button, input')) {
    return !(element as HTMLButtonElement | HTMLInputElement).disabled;
  }
  return true;
}

export function buildEditModeUrl(urlLike: string): string {
  const url = new URL(urlLike);
  url.searchParams.set('e', 'T');
  return url.toString();
}

export function findEditButton(root: ParentNode = document): HTMLElement | null {
  const selectors = [
    'button#edit',
    'input#edit',
    'a#edit',
    '#tbl_edit button',
    '#tbl_edit input',
    '#tbl_edit a',
    '.uir-button #edit',
  ];

  for (const selector of selectors) {
    const element = root.querySelector<HTMLElement>(selector);
    if (element && isUsableButton(element)) return element;
  }

  return null;
}

function getButtonNavigationUrl(button: HTMLElement, urlLike: string): string | undefined {
  if (button.tagName.toUpperCase() === 'A' && (button as HTMLAnchorElement).href) {
    return (button as HTMLAnchorElement).href;
  }

  const inlineHandler = button.getAttribute('onclick') ?? '';
  if (/\be\b/i.test(inlineHandler) && /addParamToURL|document\.location|location\.href/i.test(inlineHandler)) {
    return buildEditModeUrl(urlLike);
  }

  return undefined;
}

export function triggerEditMode(urlLike: string, root: ParentNode = document): boolean {
  if (isEditMode(urlLike)) return false;

  const button = findEditButton(root);
  if (!button) return false;

  const fallbackUrl = getButtonNavigationUrl(button, urlLike);
  button.click();
  const ownerDocument = root.nodeType === Node.DOCUMENT_NODE
    ? root as Document
    : root.ownerDocument ?? document;
  const ownerLocation = ownerDocument.defaultView?.location ?? location;
  if (fallbackUrl && !isEditMode(ownerLocation.href)) {
    ownerLocation.assign(fallbackUrl);
  }
  return true;
}

function resolveShortcut(context?: FeatureContext): string {
  const configured = context?.settings?.shortcutKey;
  return String(configured || 'e').trim().slice(0, 1).toLowerCase() || 'e';
}

function onKeydown(event: KeyboardEvent): void {
  if (!matchesPlainShortcut(event, shortcutKey)) return;
  if (!triggerEditMode(activeUrl, activeContentDocument)) return;

  event.preventDefault();
}

function install(context?: FeatureContext): void {
  shortcutKey = resolveShortcut(context);
  const nextDocument = context?.uiAdapter?.contentDocument ?? document;
  if (installed && nextDocument !== activeContentDocument) cleanup();
  activeContentDocument = nextDocument;
  activeUrl = context?.url ?? activeUrl;
  if (installed) return;

  activeContentDocument.addEventListener('keydown', onKeydown, true);
  installed = true;
}

function cleanup(): void {
  if (!installed) return;

  activeContentDocument.removeEventListener('keydown', onKeydown, true);
  installed = false;
}

const entry: FeatureEntry = {
  onEnable(context) {
    install(context);
  },
  onDisable() {
    cleanup();
  },
  onPageLoad(context) {
    install(context);
    shortcutKey = resolveShortcut(context);
    activeUrl = context.url;
  },
};

export default entry;
