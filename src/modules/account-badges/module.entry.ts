import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getActiveDocument as resolveActiveDocument, getActiveWindow as resolveActiveWindow } from '../../core/dom/document';
import { ensureDocumentStyle } from '../../core/dom/styles';
import { runRegisteredCleanup } from '../../core/lifecycle-scope-utils';
import { resolveBooleanSetting } from '../../core/utils/settings';
import {
  ACCOUNT_SWITCHER_RENDERED_EVENT,
  extractAccountGroupCandidateFromHref,
  parseAccountEnvironment,
  findVisibleRoleSwitcherPopovers,
  getCurrentHostAccountCandidate,
  getCleanAccountSwitcherText,
  getRoleAccountItems,
  isMyRolesPage,
  isRoleMenuTrigger,
  isRoleAccountSwitcherOwnerActive,
  mutationIncludesAccountSwitcherNode,
  normalizeText,
  createAnimationFramePassScheduler,
  createAccountSwitcherObserverBurst,
  requestAccountSwitcherPasses,
} from '../account-switcher-shared';

const STYLE_ID = 'nsp-account-badges-style';
const GENERATED_BADGE_SELECTOR = 'span[data-nsp-account-badge="1"]';
const BADGE_TYPE_ATTR = 'data-nsp-account-badge-type';
const GENERATED_KIND_ATTR = 'data-nsp-generated';
const MY_ROLES_ORIGINAL_ENV_ATTR = 'data-nsp-account-badge-original-env';
interface NativeIndicatorLocation {
  item: HTMLElement; link: HTMLAnchorElement; href: string; parent: Node; anchor: Comment; node: Element; label: string;
}
interface NativeTextChange {
  item: HTMLElement; link: HTMLAnchorElement; href: string; node: Text; parent: Node; original: string; label: string;
}
interface NativeRoleChange {
  children: Node[]; applied: Node[]; appliedText: string; parent: Node | null; accountButton: HTMLButtonElement | null; accountLabel: string;
  originalAttribute: string | null; badgeType: string | null; appliedType: string; appliedOriginal: string;
}
interface NativeBadgeChanges {
  removed: NativeIndicatorLocation[]; text: NativeTextChange[]; roles: Map<HTMLElement, NativeRoleChange>;
  rows: Map<HTMLElement, string | null>; accounts: Map<HTMLElement, { link: HTMLAnchorElement; href: string }>; generated: Set<HTMLElement>;
}
const nativeChanges = new Map<Document, NativeBadgeChanges>();
function changesFor(doc: Document): NativeBadgeChanges {
  let changes = nativeChanges.get(doc);
  if (!changes) {
    changes = { removed: [], text: [], roles: new Map(), rows: new Map(), accounts: new Map(), generated: new Set() };
    nativeChanges.set(doc, changes);
  }
  return changes;
}
function isCurrentNativeDocument(doc: Document): boolean {
  try {
    const win = doc.defaultView;
    if (!win || win.document !== doc) return false;
    const frame = win.frameElement as HTMLIFrameElement | null;
    return !frame || (frame.isConnected && frame.contentDocument === doc);
  } catch { return false; }
}
function sameNativeAccount(item: HTMLElement, link: HTMLAnchorElement, href: string): boolean {
  return item.isConnected && link.isConnected && item.contains(link) && link.getAttribute('href') === href;
}
const NETSUITE_NEXT_BADGE_IMAGE_PATTERN =
  /(?:c93ab55827a0179376fd|cdcc5bdcb0e9e10480e1|f4554b7ae0a791230a8d|popover-(?:sb|dm|qa))\.svg/i;
const NATIVE_BADGE_CANDIDATE_SELECTOR = [
  '[data-widget="Badge"]',
  '[data-type="Badge"]',
  '[data-type="badge"]',
  '[data-type="Sandbox"]',
  '[data-type="sandbox"]',
  'span[data-widget="Text"]',
  'span',
  'div[class*="badge"]',
  'div[class*="Badge"]',
  'div[class*="pill"]',
  'div[class*="Pill"]',
  'div[class*="chip"]',
  'div[class*="Chip"]',
  'div[class*="env"]',
  'div[class*="Env"]',
  'div[class*="sandbox"]',
  'div[class*="Sandbox"]',
  'div[class^="uif"]',
  'div[class*=" uif"]',
  'span[class*="badge"]',
  'span[class*="Badge"]',
  'span[class*="pill"]',
  'span[class*="Pill"]',
  'span[class*="chip"]',
  'span[class*="Chip"]',
  'span[class*="env"]',
  'span[class*="Env"]',
  'span[class*="sandbox"]',
  'span[class*="Sandbox"]',
  '[aria-label="SB"]',
  '[aria-label="Sandbox"]',
  '[title="SB"]',
  '[title="Sandbox"]',
  'img[src*="/images/"]',
  'img[src*="popover-"]',
  'img[src*="c93ab55827a0179376fd.svg"]',
  'img[src*="cdcc5bdcb0e9e10480e1.svg"]',
  'img[src*="f4554b7ae0a791230a8d.svg"]',
  'svg[data-icon]',
].join(',');
const DEFAULT_SETTINGS = {
  annotateMyRoles: true,
  showSyntheticBadges: true,
};

let enabled = false;
let menuObserver: MutationObserver | null = null;
const observerBurst = createAccountSwitcherObserverBurst();
let annotateMyRolesEnabled = DEFAULT_SETTINGS.annotateMyRoles;
let showSyntheticBadgesEnabled = DEFAULT_SETTINGS.showSyntheticBadges;
let activeDocument: Document | null = null;
const getActiveDocument = (): Document => resolveActiveDocument(activeDocument);
const getActiveWindow = (): Window => resolveActiveWindow(activeDocument, window);

const scheduleAnnotationPass = createAnimationFramePassScheduler(
  getActiveWindow,
  () => enabled,
  () => {
    annotateAccountBadgesPopovers();
    annotateMyRolesRows();
  },
);

type ParsedBadge = {
  label: 'PROD' | 'TSTDRV' | 'RP' | `SB${number}` | `RP${number}` | 'QA' | 'DM' | 'OTHER';
  sbIndex?: number;
};

type BadgeType = 'prod' | 'sb' | 'rp' | 'tstdrv' | 'qa' | 'dm' | 'other';

const BADGE_TYPE_COLORS: Record<BadgeType, { background: string; color: string }> = {
  prod: { background: '#4b5563', color: '#ffffff' },
  sb: { background: '#af9553', color: '#ffffff' },
  rp: { background: '#64748b', color: '#ffffff' },
  tstdrv: { background: '#c7372f', color: '#ffffff' },
  qa: { background: '#a96f4d', color: '#ffffff' },
  dm: { background: '#437c94', color: '#ffffff' },
  other: { background: '#64748b', color: '#ffffff' },
};

function applyGeneratedBadgeInlineStyle(badge: HTMLElement, badgeType: BadgeType): void {
  const colors = BADGE_TYPE_COLORS[badgeType];
  badge.style.setProperty('align-items', 'center', 'important');
  badge.style.setProperty('background', colors.background, 'important');
  badge.style.setProperty('background-color', colors.background, 'important');
  badge.style.setProperty('border', '0', 'important');
  badge.style.setProperty('border-radius', '4px', 'important');
  badge.style.setProperty('box-sizing', 'border-box', 'important');
  badge.style.setProperty('color', colors.color, 'important');
  badge.style.setProperty('display', 'inline-flex', 'important');
  badge.style.setProperty('flex', '0 0 46px', 'important');
  badge.style.setProperty('font-family', 'Arial, Helvetica, sans-serif', 'important');
  badge.style.setProperty('font-size', '0', 'important');
  badge.style.setProperty('font-weight', '700', 'important');
  badge.style.setProperty('height', '22px', 'important');
  badge.style.setProperty('justify-content', 'center', 'important');
  badge.style.setProperty('letter-spacing', '0', 'important');
  badge.style.setProperty('line-height', '16px', 'important');
  badge.style.setProperty('max-width', '46px', 'important');
  badge.style.setProperty('min-width', '46px', 'important');
  badge.style.setProperty('overflow', 'visible', 'important');
  badge.style.setProperty('padding', '1px 0 2px', 'important');
  badge.style.setProperty('text-align', 'center', 'important');
  badge.style.setProperty('width', '46px', 'important');
}

function parseSandboxIndexFromLabel(label: string): number | undefined {
  const normalized = label.toUpperCase();

  const directSb = normalized.match(/\bSB[_\s-]*(\d+)\b/);
  if (directSb) {
    return Number.parseInt(directSb[1], 10);
  }

  const sandboxWord = normalized.match(/\bSANDBOX\s*[_\- ]\s*(\d+)\b/);
  if (sandboxWord) {
    return Number.parseInt(sandboxWord[1], 10);
  }

  return undefined;
}

function parseBadgeLabelFromCompany(company: string | null): ParsedBadge {
  const parsed = parseAccountEnvironment(company);
  if (parsed.label === 'OTHER') return { label: 'OTHER' };
  return { label: parsed.label, sbIndex: parsed.sbIndex };
}

function parseBadgeLabelFromText(value: string): ParsedBadge {
  const normalized = value.toUpperCase();
  if (/\b(?:TD|TSTDRV)[_ -]?\d+\b/.test(normalized)) return { label: 'TSTDRV' };
  if (/\bQA\b/.test(normalized)) return { label: 'QA' };
  if (/\bDM\b|\bDEMO\b/.test(normalized)) return { label: 'DM' };
  if (/\bPROD(?:UCTION)?\b/.test(normalized)) return { label: 'PROD' };

  const sandboxIndex = parseSandboxIndexFromLabel(value);
  if (sandboxIndex) return { label: `SB${sandboxIndex}`, sbIndex: sandboxIndex };
  if (/\bSANDBOX\b|\bSB\b/.test(normalized)) return { label: 'SB1', sbIndex: 1 };

  const releasePreviewSandbox = normalized.match(/\bRP[_\s-]*SB[_\s-]*(\d+)\b|\bSB[_\s-]*(\d+)[_\s-]*RP\b/);
  if (releasePreviewSandbox) {
    const rpIndex = Number.parseInt(releasePreviewSandbox[1] ?? releasePreviewSandbox[2], 10);
    return { label: `RP${rpIndex}`, sbIndex: rpIndex };
  }

  const releasePreview = normalized.match(/\bRP[_\s-]*(\d+)?\b|\bRELEASE\s+PREVIEW\b/);
  if (releasePreview) {
    const rpIndex = releasePreview[1] ? Number.parseInt(releasePreview[1], 10) : sandboxIndex;
    return rpIndex ? { label: `RP${rpIndex}`, sbIndex: rpIndex } : { label: 'RP' };
  }

  return { label: 'OTHER' };
}

function resolveBadgeLabel(company: string | null, visibleText = ''): ParsedBadge {
  const fromCompany = parseBadgeLabelFromCompany(company);
  if (fromCompany.label !== 'OTHER') return fromCompany;
  return parseBadgeLabelFromText(visibleText);
}

function getVisibleBadgeLabel(label: string): string {
  const normalized = normalizeText(label).replace(/[-\s]+/g, '_').toUpperCase();
  if (normalized === 'TSTDRV' || normalized === 'DM' || normalized === 'DEMO') return 'DEMO';
  if (normalized === 'RP' || normalized === 'RELEASE_PREVIEW') return 'RP_0';

  const sandboxMatch = normalized.match(/^SB_?(\d+)$/);
  if (sandboxMatch) return `SB_${sandboxMatch[1]}`;

  const releasePreviewMatch = normalized.match(/^RP_?(\d+)$/);
  if (releasePreviewMatch) return `RP_${releasePreviewMatch[1]}`;

  return normalized;
}

function isChangeAccountLink(link: HTMLAnchorElement | null): boolean {
  if (!link) return false;
  const href = link.getAttribute('href') ?? '';
  return href.includes('/app/login/secure/changeaccount.nl');
}

function getChangeAccountLink(item: HTMLElement): HTMLAnchorElement | null {
  if (item.tagName === 'A') return isChangeAccountLink(item as HTMLAnchorElement) ? item as HTMLAnchorElement : null;
  const link = item.querySelector('a') as HTMLAnchorElement | null;
  return isChangeAccountLink(link) ? link : null;
}

function extractCompanyFromLink(link: HTMLAnchorElement): string | null {
  const href = link.getAttribute('href') ?? '';

  return extractAccountGroupCandidateFromHref(href) ?? getCurrentHostAccountCandidate(getActiveDocument().location.hostname);
}

function ensureAccountBadgesStyles(root: Document = getActiveDocument()): void {
  ensureDocumentStyle(root, STYLE_ID, `
${GENERATED_BADGE_SELECTOR} {
  align-items: center !important;
  box-sizing: border-box !important;
  display: inline-flex !important;
  flex: 0 0 46px !important;
  font-feature-settings: "tnum";
  font-variant-numeric: tabular-nums;
  height: 22px !important;
  justify-content: center !important;
  margin-left: 8px !important;
  max-width: 46px !important;
  min-width: 46px !important;
  overflow: visible !important;
  padding: 1px 0 2px !important;
  border-radius: 4px !important;
  border: 0 !important;
  color: #ffffff !important;
  background: #64748b !important;
  font-family: Arial, Helvetica, sans-serif !important;
  font-size: 0 !important;
  line-height: 16px !important;
  font-weight: 700 !important;
  letter-spacing: 0 !important;
  text-align: center !important;
  width: 46px !important;
}

${GENERATED_BADGE_SELECTOR}[data-nsp-visible-label]::after {
  content: attr(data-nsp-visible-label);
  display: block;
  font-size: 11px !important;
  font-weight: 700 !important;
  line-height: 16px !important;
  overflow: visible !important;
  padding-bottom: 1px !important;
}

${GENERATED_BADGE_SELECTOR} span[data-nsp-account-badge-text="1"] {
  display: block !important;
  font-size: 0 !important;
  line-height: 16px !important;
  min-width: 0 !important;
  overflow: visible !important;
  padding-bottom: 1px !important;
}

${GENERATED_BADGE_SELECTOR}[${BADGE_TYPE_ATTR}="prod"],
span[data-widget="Text"][${BADGE_TYPE_ATTR}="prod"] {
  color: #ffffff !important;
  background: #4b5563 !important;
}

${GENERATED_BADGE_SELECTOR}[${BADGE_TYPE_ATTR}="sb"],
span[data-widget="Text"][${BADGE_TYPE_ATTR}="sb"] {
  color: #ffffff !important;
  background: #af9553 !important;
}

${GENERATED_BADGE_SELECTOR}[${BADGE_TYPE_ATTR}="rp"],
span[data-widget="Text"][${BADGE_TYPE_ATTR}="rp"] {
  color: #ffffff !important;
  background: #64748b !important;
}

${GENERATED_BADGE_SELECTOR}[${BADGE_TYPE_ATTR}="tstdrv"],
span[data-widget="Text"][${BADGE_TYPE_ATTR}="tstdrv"] {
  color: #ffffff !important;
  background: #c7372f !important;
}

${GENERATED_BADGE_SELECTOR}[${BADGE_TYPE_ATTR}="qa"],
span[data-widget="Text"][${BADGE_TYPE_ATTR}="qa"] {
  color: #ffffff !important;
  background: #a96f4d !important;
}

${GENERATED_BADGE_SELECTOR}[${BADGE_TYPE_ATTR}="dm"],
span[data-widget="Text"][${BADGE_TYPE_ATTR}="dm"] {
  color: #ffffff !important;
  background: #437c94 !important;
}

span[data-widget="Text"][${BADGE_TYPE_ATTR}] {
  align-items: center !important;
  box-sizing: border-box !important;
  display: inline-flex !important;
  flex: 0 0 46px !important;
  font-feature-settings: "tnum";
  font-variant-numeric: tabular-nums;
  height: 22px !important;
  justify-content: center !important;
  max-width: 46px !important;
  min-width: 46px !important;
  overflow: visible !important;
  padding: 1px 0 2px !important;
  border-radius: 4px !important;
  border: 0 !important;
  font-family: Arial, Helvetica, sans-serif !important;
  font-size: 11px !important;
  line-height: 16px !important;
  font-weight: 700 !important;
  letter-spacing: 0 !important;
  text-align: center !important;
  width: 46px !important;
}

img[src*="c93ab55827a0179376fd.svg"],
img[src*="cdcc5bdcb0e9e10480e1.svg"],
img[src*="f4554b7ae0a791230a8d.svg"],
img[src*="popover-sb.svg"],
img[src*="popover-dm.svg"],
img[src*="popover-qa.svg"] {
  box-sizing: border-box;
  flex: 0 0 46px;
  height: 20px;
  max-width: 46px;
  min-width: 46px;
  object-fit: contain;
  vertical-align: middle;
  width: 46px;
}
`);
}

function removeStyles(root: Document | null): void {
  const style = root?.getElementById(STYLE_ID);
  style?.remove();
}

function normalizeEnvironmentBadgeText(value: string | null | undefined): string {
  return normalizeText(value ?? '')
    .replace(/[-\s]+/g, '_')
    .toUpperCase();
}

function isEnvironmentBadgeText(value: string | null | undefined): boolean {
  const text = normalizeEnvironmentBadgeText(value);
  return /^(?:PROD(?:UCTION)?|RP(?:_\d+)?|RELEASE_PREVIEW|SB_?\d*|TSTDRV|QA|DM|DEMO)$/.test(text);
}

function badgeTextMatchesExpected(value: string | null | undefined, expectedLabel: string): boolean {
  const text = normalizeEnvironmentBadgeText(value);
  if (!text) return false;

  const expected = normalizeEnvironmentBadgeText(expectedLabel);
  const visibleExpected = normalizeEnvironmentBadgeText(getVisibleBadgeLabel(expectedLabel));
  if (text === expected || text === visibleExpected) return true;
  if ((expectedLabel === 'TSTDRV' || expectedLabel === 'DM') && text === 'DEMO') return true;
  if (expectedLabel.startsWith('SB') && text === `SB${expectedLabel.slice(2) || '1'}`) return true;
  if (expectedLabel.startsWith('RP') && text === `RP${expectedLabel.slice(2) || '0'}`) return true;
  return false;
}

function hasNativeBadgeSignal(node: Element): boolean {
  const className = typeof node.className === 'string' ? node.className.toLowerCase() : '';
  return (
    node.getAttribute('data-widget') === 'Badge' ||
    /\b(?:badge|pill|tag|chip|env|environment|sandbox)\b/.test(className)
  );
}

function hasMeaningfulTextOutsideNode(root: HTMLElement, excludedNode: Element): boolean {
  const textParts: string[] = [];
  const ownerDocument = root.ownerDocument;
  const showText = ownerDocument.defaultView?.NodeFilter.SHOW_TEXT ?? NodeFilter.SHOW_TEXT;
  const walker = ownerDocument.createTreeWalker(root, showText);

  while (walker.nextNode()) {
    const textNode = walker.currentNode;
    const parent = textNode.parentElement;
    if (!parent) continue;
    if (excludedNode.contains(textNode)) continue;
    if (parent.closest(GENERATED_BADGE_SELECTOR)) continue;
    if (parent.closest('[data-nsp-account-id-copy="1"], [data-nsp-account-id-badge="1"]')) continue;

    const text = normalizeText(textNode.textContent);
    if (text) textParts.push(text);
  }

  const text = normalizeText(textParts.join(' '));
  if (!text) return false;
  if (/^COPY$/i.test(text)) return false;
  return !isEnvironmentBadgeText(text);
}

function getNativeBadgeSearchRoots(item: HTMLElement, link: HTMLAnchorElement): HTMLElement[] {
  const roots = new Set<HTMLElement>();
  const addRoot = (root: Element | null | undefined) => {
    if (root && 'style' in root && root.contains(link)) roots.add(root as HTMLElement);
  };

  addRoot(item);
  addRoot(link);
  addRoot(link.parentElement);
  addRoot(link.closest('div[data-widget="MenuItem"], [role="menuitem"], li'));
  addRoot(link.closest('td'));
  addRoot(link.closest('tr'));

  return Array.from(roots).sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length);
}

function isLikelyNativeEnvironmentBadge(
  node: Element,
  item: HTMLElement,
  link: HTMLAnchorElement | null,
  expectedLabel: string,
): node is HTMLElement | SVGElement {
  if (node.matches(GENERATED_BADGE_SELECTOR) || node.closest(GENERATED_BADGE_SELECTOR)) return false;
  if (node.closest('[data-nsp-account-id-copy="1"], [data-nsp-account-id-badge="1"]')) return false;
  if (!item.contains(node)) return false;
  if (node === item || node === link || (link && node.contains(link))) return false;

  const tagName = node.tagName.toLowerCase();
  if (node.tagName === 'IMG') {
    const src = node.getAttribute('src') ?? '';
    return NETSUITE_NEXT_BADGE_IMAGE_PATTERN.test(src);
  }
  if (tagName === 'svg' && node.hasAttribute('data-icon')) return true;
  if (isVisualOnlyNativeEnvironmentBadge(node, item, link, expectedLabel)) return true;

  const text = normalizeText(node.textContent);
  if (!isEnvironmentBadgeText(text)) return false;
  if (text.length > 16) return false;
  if (hasNativeBadgeSignal(node)) return true;

  // Classic can render account names as text nodes followed by a bare short "SB" span.
  return hasMeaningfulTextOutsideNode(link ?? item, node);
}

function isVisualOnlyNativeEnvironmentBadge(
  node: Element,
  item: HTMLElement,
  link: HTMLAnchorElement | null,
  expectedLabel: string,
): boolean {
  if (!('style' in node)) return false;
  if (!/^(?:SB\d+|RP\d*|RP)$/i.test(expectedLabel)) return false;
  if (node === item || node === link || node.contains(link)) return false;
  if (node.querySelector('a,button,input,select,textarea')) return false;

  const ownText = normalizeText(node.textContent);
  const accessibleText = normalizeText(
    `${node.getAttribute('aria-label') ?? ''} ${node.getAttribute('title') ?? ''}`,
  );
  if (ownText && !isEnvironmentBadgeText(ownText)) return false;
  if (accessibleText && !isEnvironmentBadgeText(accessibleText)) return false;

  const classTokens = String(node.className || '')
    .split(/\s+/)
    .filter(Boolean);
  const looksLikeNetSuiteGeneratedBadgeShell =
    classTokens.length >= 2 && classTokens.length <= 4 && classTokens.every((token) => /^uif\d+$/.test(token));
  if (!looksLikeNetSuiteGeneratedBadgeShell) return false;

  const style = node.ownerDocument.defaultView?.getComputedStyle(node) ?? getComputedStyle(node);
  const rect = node.getBoundingClientRect();
  const hasVisualBadgeSize =
    rect.width > 8 && rect.width <= 48 && rect.height > 8 && rect.height <= 32;
  const hasClassicFlexMarker =
    /flex-shrink\s*:\s*0/i.test(node.getAttribute('style') ?? '') || style.flexShrink === '0';

  return hasClassicFlexMarker || hasVisualBadgeSize;
}

function removeNativeEnvironmentBadges(item: HTMLElement, link: HTMLAnchorElement, expectedLabel: string): number {
  const nativeBadges = new Set<Element>();
  for (const root of getNativeBadgeSearchRoots(item, link)) {
    for (const node of Array.from(root.querySelectorAll(NATIVE_BADGE_CANDIDATE_SELECTOR))) {
      if (isLikelyNativeEnvironmentBadge(node, root, link, expectedLabel)) nativeBadges.add(node);
    }
  }

  for (const badge of nativeBadges) {
    if ([...nativeBadges].some((other) => other !== badge && other.contains(badge))) continue;
    const parent = badge.parentNode;
    if (!parent) continue;
    const anchor = item.ownerDocument.createComment('nsp-account-badges-native');
    changesFor(item.ownerDocument).removed.push({ item, link, href: link.getAttribute('href') ?? '', parent, anchor, node: badge, label: expectedLabel });
    parent.replaceChild(anchor, badge);
  }

  return nativeBadges.size + removeNativeEnvironmentBadgeTextNodes(item, link, expectedLabel);
}

function removeNativeEnvironmentBadgeTextNodes(
  item: HTMLElement,
  link: HTMLAnchorElement,
  expectedLabel: string,
): number {
  let removedCount = 0;

  for (const root of getNativeBadgeSearchRoots(item, link)) {
    const ownerDocument = root.ownerDocument;
    const showText = ownerDocument.defaultView?.NodeFilter.SHOW_TEXT ?? NodeFilter.SHOW_TEXT;
    const walker = ownerDocument.createTreeWalker(root, showText);
    const nodesToClear: Text[] = [];

    while (walker.nextNode()) {
      const textNode = walker.currentNode as Text;
      const parent = textNode.parentElement;
      if (!parent) continue;
      if (parent.closest(GENERATED_BADGE_SELECTOR)) continue;
      if (parent.closest('[data-nsp-account-id-copy="1"], [data-nsp-account-id-badge="1"]')) continue;

      const text = normalizeText(textNode.textContent);
      if (!isEnvironmentBadgeText(text)) continue;
      if (!badgeTextMatchesExpected(text, expectedLabel)) continue;
      nodesToClear.push(textNode);
    }

    for (const textNode of nodesToClear) {
      if (!textNode.parentElement) continue;
      changesFor(item.ownerDocument).text.push({ item, link, href: link.getAttribute('href') ?? '', node: textNode, parent: textNode.parentNode!, original: textNode.data, label: expectedLabel });
      textNode.data = '';
      removedCount += 1;
    }
  }

  return removedCount;
}

function ensureGeneratedBadge(item: HTMLElement, label: string): void {
  const changes = changesFor(item.ownerDocument);
  const generatedBadges = Array.from(item.querySelectorAll(GENERATED_BADGE_SELECTOR)) as HTMLElement[];
  let badge = generatedBadges[0] ?? null;
  generatedBadges.slice(1).forEach((duplicate) => { if (changes.generated.has(duplicate)) duplicate.remove(); });
  if (badge && !changes.generated.has(badge)) return;

  if (!badge) {
    badge = item.ownerDocument.createElement('span');
    badge.setAttribute('data-widget', 'Badge');
    badge.setAttribute('data-nsp-account-badge', '1');
    badge.setAttribute(GENERATED_KIND_ATTR, 'true');
    changes.generated.add(badge);

    const inner = item.ownerDocument.createElement('span');
    inner.setAttribute('data-nsp-account-badge-text', '1');
    badge.appendChild(inner);

    const host =
      (item.querySelector('div[data-widget="StackPanel"]') as HTMLElement | null) ??
      (item.querySelector('div[data-widget="MenuItemContent"]') as HTMLElement | null) ??
      item;
    host.appendChild(badge);
  }

  const badgeType = getBadgeType(label);
  badge.setAttribute(BADGE_TYPE_ATTR, badgeType);
  badge.setAttribute('data-nsp-label', label);
  badge.setAttribute('data-nsp-visible-label', getVisibleBadgeLabel(label));
  badge.setAttribute('aria-label', label);
  badge.title = label;
  applyGeneratedBadgeInlineStyle(badge, badgeType);

  let icon = badge.querySelector('img[data-nsp-account-badge-icon="1"]') as HTMLImageElement | null;
  badge.removeAttribute('data-nsp-account-badge-icon-only');
  icon?.remove();

  const textNode =
    (badge.querySelector('span[data-nsp-account-badge-text="1"]') as HTMLSpanElement | null) ??
    (badge.querySelector('span') as HTMLSpanElement | null);
  if (textNode) {
    textNode.setAttribute('data-nsp-account-badge-text', '1');
    textNode.textContent = getVisibleBadgeLabel(label);
    textNode.style.setProperty('display', 'block', 'important');
    textNode.style.setProperty('font-size', '0', 'important');
    textNode.style.setProperty('line-height', '16px', 'important');
    textNode.style.setProperty('overflow', 'visible', 'important');
    textNode.style.setProperty('padding-bottom', '1px', 'important');
  } else {
    const nextTextNode = item.ownerDocument.createElement('span');
    nextTextNode.setAttribute('data-nsp-account-badge-text', '1');
    nextTextNode.textContent = getVisibleBadgeLabel(label);
    nextTextNode.style.setProperty('display', 'block', 'important');
    nextTextNode.style.setProperty('font-size', '0', 'important');
    nextTextNode.style.setProperty('line-height', '16px', 'important');
    nextTextNode.style.setProperty('overflow', 'visible', 'important');
    nextTextNode.style.setProperty('padding-bottom', '1px', 'important');
    badge.appendChild(nextTextNode);
  }
}

function getBadgeType(label: string): BadgeType {
  const normalized = normalizeText(label).replace(/[-\s]+/g, '_').toUpperCase();
  if (normalized === 'PROD' || normalized === 'PRODUCTION') return 'prod';
  if (normalized === 'TSTDRV') return 'tstdrv';
  if (normalized === 'QA') return 'qa';
  if (normalized === 'DM' || normalized === 'DEMO') return 'dm';
  if (normalized === 'RP' || normalized === 'RELEASE_PREVIEW' || /^RP_?\d+$/.test(normalized)) return 'rp';
  if (/^SB_?\d+$/.test(normalized)) return 'sb';
  return 'other';
}

function parseBadgeFromEnvironmentText(value: string, accountLabel: string): ParsedBadge {
  const normalized = value.trim().toLowerCase();
  const sandboxIndex = parseSandboxIndexFromLabel(accountLabel);
  const upperAccountLabel = accountLabel.toUpperCase();

  if (/\bTSTDRV\d+\b/.test(upperAccountLabel)) {
    return { label: 'TSTDRV' };
  }
  if (/\bQA\b/.test(upperAccountLabel)) return { label: 'QA' };
  if (/\bDM\b|\bDEMO\b/.test(upperAccountLabel)) return { label: 'DM' };

  if (normalized === 'production') return { label: 'PROD' };
  if (normalized === 'sandbox') {
    if (sandboxIndex) return { label: `SB${sandboxIndex}`, sbIndex: sandboxIndex };
    return { label: 'SB1', sbIndex: 1 };
  }

  if (normalized === 'release preview') {
    if (sandboxIndex) return { label: `RP${sandboxIndex}`, sbIndex: sandboxIndex };
    return { label: 'RP' };
  }

  return { label: 'OTHER' };
}

function annotateMyRolesRows(): void {
  if (!annotateMyRolesEnabled) return;
  const root = getActiveDocument();
  if (!isMyRolesPage(root.location.pathname)) return;

  const envSpans = root.querySelectorAll(
    'div[data-widget="GridRowSegment"][data-row-type="data"] div[data-widget="TextBoxCell"][data-index="1"] span[data-widget="Text"]',
  ) as NodeListOf<HTMLElement>;

  for (const envSpan of envSpans) {
    const changes = changesFor(root);
    const previous = changes.roles.get(envSpan);
    if (previous && (envSpan.textContent !== previous.appliedText || envSpan.childNodes.length !== previous.applied.length || previous.applied.some((child, index) => envSpan.childNodes[index] !== child))) continue;
    const original = previous ? normalizeText(previous.children.map((child) => child.textContent ?? '').join('')) : envSpan.getAttribute(MY_ROLES_ORIGINAL_ENV_ATTR) ?? normalizeText(envSpan.textContent);
    const row = envSpan.closest('div[data-widget="GridRowSegment"][data-row-type="data"]') as HTMLElement | null;
    const accountButton = row?.querySelector(
      'div[data-widget="TemplatedCell"][data-index="0"] button[data-widget="Button"]',
    ) as HTMLButtonElement | null;
    const accountLabel = accountButton?.textContent ?? '';

    const parsed = parseBadgeFromEnvironmentText(original, accountLabel);
    if (parsed.label === 'OTHER') continue;

    if (previous) continue;
    const snapshot: NativeRoleChange = {
      children: Array.from(envSpan.childNodes), applied: [], appliedText: getVisibleBadgeLabel(parsed.label), parent: envSpan.parentNode, accountButton, accountLabel,
      originalAttribute: envSpan.getAttribute(MY_ROLES_ORIGINAL_ENV_ATTR),
      badgeType: envSpan.getAttribute(BADGE_TYPE_ATTR), appliedType: getBadgeType(parsed.label), appliedOriginal: original,
    };
    envSpan.setAttribute(MY_ROLES_ORIGINAL_ENV_ATTR, original);
    envSpan.setAttribute(BADGE_TYPE_ATTR, snapshot.appliedType);
    envSpan.replaceChildren(root.createTextNode(getVisibleBadgeLabel(parsed.label)));
    snapshot.applied = Array.from(envSpan.childNodes);
    changes.roles.set(envSpan, snapshot);
  }
}

function annotateMenuItem(item: HTMLElement): void {
  const link = getChangeAccountLink(item);
  if (!link) return;

  const company = extractCompanyFromLink(link);
  const parsed = resolveBadgeLabel(company, getCleanAccountSwitcherText(link ?? item));
  if (parsed.label === 'OTHER') return;

  const changes = changesFor(item.ownerDocument);
  if (changes.rows.has(item)) {
    if (item.getAttribute('data-nsp-account-badge-row') !== '1') return;
    const account = changes.accounts.get(item);
    const replacement = Array.from(item.querySelectorAll(NATIVE_BADGE_CANDIDATE_SELECTOR))
      .some((candidate) => isLikelyNativeEnvironmentBadge(candidate, item, link, parsed.label));
    if (!account || account.link !== link || account.href !== link.getAttribute('href') || replacement) {
      changes.generated.forEach((badge) => { if (item.contains(badge)) badge.remove(); });
    }
    return;
  }
  if (!changes.rows.has(item)) changes.rows.set(item, item.getAttribute('data-nsp-account-badge-row'));
  changes.accounts.set(item, { link, href: link.getAttribute('href') ?? '' });
  item.setAttribute('data-nsp-account-badge-row', '1');
  const removedNativeBadgeCount = removeNativeEnvironmentBadges(item, link, parsed.label);
  if (removedNativeBadgeCount > 0) {
    ensureGeneratedBadge(item, parsed.label);
    return;
  }

  // Create synthetic badges for environments that NetSuite Classic may not render as stable text/SVG badges.
  if (
    showSyntheticBadgesEnabled &&
    (parsed.label === 'PROD' ||
      parsed.label === 'TSTDRV' ||
      parsed.label === 'QA' ||
      parsed.label === 'DM' ||
      parsed.label.startsWith('SB') ||
      parsed.label.startsWith('RP'))
  ) {
    ensureGeneratedBadge(item, parsed.label);
  }
}

function annotateAccountBadgesPopovers(): void {
  const root = getActiveDocument();
  if (isRoleAccountSwitcherOwnerActive(root)) return;
  const popovers = findVisibleRoleSwitcherPopovers(root);

  for (const popover of popovers) {
    const menuItems = getRoleAccountItems(popover);
    menuItems.forEach((item) => annotateMenuItem(item));
  }
}

let cancelAnnotationPasses: (() => void) | undefined;

const requestAnnotationPasses = (): void => {
  cancelAnnotationPasses?.();
  cancelAnnotationPasses = requestAccountSwitcherPasses(scheduleAnnotationPass, getActiveWindow());
};

function installObserver(root: Document): void {
  if (menuObserver) return;

  const Observer = root.defaultView?.MutationObserver ?? MutationObserver;
  menuObserver = new Observer((mutations) => {
    if (!observerBurst.isActive() && !mutationIncludesAccountSwitcherNode(mutations)) return;
    scheduleAnnotationPass();
  });

  menuObserver.observe(root.body, {
    childList: true,
    subtree: true,
  });

  observerBurst.setActive(false);
}

function installInteractionBoost(root: Document): void {
  const runImmediateAnnotation = () => {
    annotateAccountBadgesPopovers();
    annotateMyRolesRows();
  };

  const onSwitcherRendered = () => {
    if (!enabled) return;
    runImmediateAnnotation();
  };

  const onInteraction = (event: Event) => {
    if (!enabled) return;

    const target = event.target as Element | null;
    if (!target) return;

    const triggerSelector =
      event.type === 'mouseover'
        ? 'button[data-automation-id="RoleMenuItem"], button[data-widget="MenuButton"], [data-nsp-switcher-other-accounts-toggle="1"], [data-nsp-switcher-group-header="1"], div[data-widget="GridRowSegment"] button[data-widget="Button"]'
        : 'button[data-automation-id="RoleMenuItem"], button[data-widget="MenuButton"], [data-nsp-switcher-other-accounts-toggle="1"], [data-nsp-switcher-group-header="1"], div[data-widget="MenuItem"], div[data-widget="GridRowSegment"] button[data-widget="Button"]';
    const trigger = target.closest(triggerSelector);

    if (!trigger && !isMyRolesPage(root.location.pathname)) return;

    observerBurst.setActive(true);
    requestAnnotationPasses();

    (root.defaultView ?? getActiveWindow()).setTimeout(() => {
      observerBurst.setActive(false);
    }, 2500);
  };

  root.addEventListener('click', onInteraction, true);
  root.addEventListener('mouseover', onInteraction, true);
  root.addEventListener(ACCOUNT_SWITCHER_RENDERED_EVENT, onSwitcherRendered);

  (installInteractionBoost as unknown as { cleanup?: () => void }).cleanup = () => {
    root.removeEventListener('click', onInteraction, true);
    root.removeEventListener('mouseover', onInteraction, true);
    root.removeEventListener(ACCOUNT_SWITCHER_RENDERED_EVENT, onSwitcherRendered);
  };
}

const uninstallInteractionBoost = (): void => runRegisteredCleanup(installInteractionBoost as unknown as { cleanup?: () => void });

function removeGeneratedBadges(root: Document | null): void {
  if (!root) return;
  const changes = nativeChanges.get(root);
  if (!changes) return;
  changes.generated.forEach((badge) => badge.remove());
  const currentDocument = isCurrentNativeDocument(root);
  const replacements = new Map<HTMLElement, boolean>();
  for (const change of [...changes.removed, ...changes.text]) {
    if (!replacements.has(change.item)) replacements.set(change.item, Array.from(change.item.querySelectorAll(NATIVE_BADGE_CANDIDATE_SELECTOR))
      .some((candidate) => isLikelyNativeEnvironmentBadge(candidate, change.item, change.link, change.label)));
  }
  for (const change of changes.removed) {
    const currentAccount = currentDocument && sameNativeAccount(change.item, change.link, change.href);
    const replacement = replacements.get(change.item);
    if (currentAccount && !replacement && change.anchor.parentNode === change.parent && change.item.contains(change.anchor) && !change.node.parentNode) {
      change.parent.replaceChild(change.node, change.anchor);
    } else change.anchor.remove();
  }
  for (const change of changes.text) {
    if (currentDocument && !replacements.get(change.item) && sameNativeAccount(change.item, change.link, change.href) && change.node.parentNode === change.parent && change.item.contains(change.node) && change.node.data === '') change.node.data = change.original;
  }
  for (const [node, previous] of changes.roles) {
    if (currentDocument && node.isConnected && node.parentNode === previous.parent && (!previous.accountButton || (previous.accountButton.isConnected && previous.accountButton.textContent === previous.accountLabel))
      && node.textContent === previous.appliedText && node.childNodes.length === previous.applied.length && previous.applied.every((child, index) => node.childNodes[index] === child)) node.replaceChildren(...previous.children);
    for (const [attribute, applied, baseline] of [[MY_ROLES_ORIGINAL_ENV_ATTR, previous.appliedOriginal, previous.originalAttribute], [BADGE_TYPE_ATTR, previous.appliedType, previous.badgeType]]) {
      if (node.getAttribute(attribute!) !== applied) continue;
      if (baseline === null) node.removeAttribute(attribute!);
      else node.setAttribute(attribute!, baseline!);
    }
  }
  changes.rows.forEach((baseline, row) => {
    if (row.getAttribute('data-nsp-account-badge-row') !== '1') return;
    if (baseline === null) row.removeAttribute('data-nsp-account-badge-row');
    else row.setAttribute('data-nsp-account-badge-row', baseline);
  });
  nativeChanges.delete(root);
}

function disableAccountBadgesRuntime(): void {
  enabled = false;
  cancelAnnotationPasses?.();
  cancelAnnotationPasses = undefined;
  scheduleAnnotationPass.cancel();
  observerBurst.setActive(false);
  uninstallInteractionBoost();
  if (menuObserver) {
    menuObserver.disconnect();
    menuObserver = null;
  }
  removeGeneratedBadges(activeDocument);
  removeStyles(activeDocument);
  activeDocument = null;
  annotateMyRolesEnabled = DEFAULT_SETTINGS.annotateMyRoles;
  showSyntheticBadgesEnabled = DEFAULT_SETTINGS.showSyntheticBadges;
}

function configureAccountBadgesRuntime(context: FeatureContext): Document {
  activeDocument = context.uiAdapter?.hostDocument ?? document;
  annotateMyRolesEnabled = resolveBooleanSetting(
    context.settings,
    'annotateMyRoles',
    DEFAULT_SETTINGS.annotateMyRoles,
  );
  showSyntheticBadgesEnabled = resolveBooleanSetting(
    context.settings,
    'showSyntheticBadges',
    DEFAULT_SETTINGS.showSyntheticBadges,
  );
  return activeDocument;
}

const entry: FeatureEntry = {
  onEnable(context) {
    disableAccountBadgesRuntime();
    enabled = true;
    const root = configureAccountBadgesRuntime(context);
    ensureAccountBadgesStyles(root);
    installObserver(root);
    installInteractionBoost(root);
    requestAnnotationPasses();
    context.scope?.add(disableAccountBadgesRuntime);
  },
  onDisable() {
    disableAccountBadgesRuntime();
  },
  onPageLoad(context) {
    const nextDocument = context.uiAdapter?.hostDocument ?? document;
    if (activeDocument !== nextDocument) {
      disableAccountBadgesRuntime();
      enabled = true;
      const root = configureAccountBadgesRuntime(context);
      ensureAccountBadgesStyles(root);
      installObserver(root);
      installInteractionBoost(root);
    } else {
      configureAccountBadgesRuntime(context);
      ensureAccountBadgesStyles(nextDocument);
    }
    annotateAccountBadgesPopovers();
    annotateMyRolesRows();
  },
};

export default entry;
