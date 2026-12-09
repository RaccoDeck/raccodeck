import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveBooleanSetting } from '../../core/utils/settings';
import { getEnvironmentBadgePalette, type EnvironmentBadgeKind } from '../../core/ui-kit/environment-badge';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import {
  extractAccountGroupCandidateFromHref,
  findVisibleRoleSwitcherPopovers,
  getCurrentHostAccountCandidate,
  getRoleAccountItems,
  isRoleAccountSwitcherOwnerActive,
  isRoleMenuTrigger,
  mutationIncludesAccountSwitcherNode,
  scheduleDeferredPass,
} from '../account-switcher-shared';

interface BadgeBaseline {
  environment: string | null;
  label: string | null;
  labelNode: HTMLElement | null;
}

let enabled = false;
const DEFAULT_SETTINGS = {
  applyToProd: true,
  applyToSb: true,
  applyToRp: true,
  applyToTstdrv: true,
};

let applyToProd = DEFAULT_SETTINGS.applyToProd;
let applyToSb = DEFAULT_SETTINGS.applyToSb;
let applyToRp = DEFAULT_SETTINGS.applyToRp;
let applyToTstdrv = DEFAULT_SETTINGS.applyToTstdrv;
let documentObserver: MutationObserver | null = null;
let activeDocument: Document | null = null;
let activeHostname = '';
let activeBridge: NativeStyleBridge | null = null;
let cancelDeferredPasses: (() => void) | undefined;
const badgeBaselines = new Map<HTMLElement, BadgeBaseline>();

function ensureAccountBadgeColorStyles(root: Document): void {
  if (activeBridge) return;
  const css = (kind: Exclude<EnvironmentBadgeKind, 'UNKNOWN'>) => {
    const palette = getEnvironmentBadgePalette(kind);
    return `[data-nsp-account-badge-colors][data-nsp-env="${kind}"] { color: ${kind === 'PROD' ? palette.border : '#fff'} !important; border-color: ${palette.border} !important; background: ${palette.background} !important; }`;
  };
  activeBridge = createNativeStyleBridge({
    moduleId: 'account-badge-colors',
    document: root,
    css: ['PROD', 'RP', 'TSTDRV', 'SB'].map((kind) => css(kind as Exclude<EnvironmentBadgeKind, 'UNKNOWN'>)).join('\n'),
  });
}

function rememberBadge(badge: HTMLElement, labelNode: HTMLElement | null): void {
  if (badgeBaselines.has(badge)) return;
  badgeBaselines.set(badge, {
    environment: badge.getAttribute('data-nsp-env'),
    label: labelNode?.textContent ?? null,
    labelNode,
  });
}

function restoreBadges(): void {
  for (const [badge, baseline] of badgeBaselines) {
    if (baseline.environment === null) badge.removeAttribute('data-nsp-env');
    else badge.setAttribute('data-nsp-env', baseline.environment);
    if (baseline.labelNode?.isConnected && baseline.label !== null) {
      baseline.labelNode.textContent = baseline.label;
    }
  }
  badgeBaselines.clear();
}

function parseEnv(company: string | null): { env: 'PROD' | 'RP' | 'TSTDRV' | 'SB' | null; label: string } {
  if (!company) return { env: null, label: '' };
  const value = company.trim().replace(/-/g, '_');

  if (/^(?:td|tstdrv)\d+$/i.test(value)) return { env: 'TSTDRV', label: 'TSTDRV' };

  const match = value.match(/^(\d+)(?:_SB(\d+))?(?:_RP)?$/i);
  if (!match) return { env: null, label: '' };

  const sb = match[2] ? Number.parseInt(match[2], 10) : undefined;
  const hasRp = /_RP$/i.test(value);

  if (sb && hasRp) return { env: 'RP', label: `RP${sb}` };
  if (sb) return { env: 'SB', label: `SB${sb}` };
  if (hasRp) return { env: 'RP', label: 'RP' };
  return { env: 'PROD', label: 'PROD' };
}

function annotatePopovers(): void {
  const root = activeDocument;
  if (!root || isRoleAccountSwitcherOwnerActive(root)) return;
  const popovers = findVisibleRoleSwitcherPopovers(root);
  for (const popover of popovers) {
    for (const item of getRoleAccountItems(popover)) {
      const link = item.querySelector('a') as HTMLAnchorElement | null;
      const company =
        extractAccountGroupCandidateFromHref(link?.getAttribute('href') ?? '') ??
        getCurrentHostAccountCandidate(activeHostname);
      const parsed = parseEnv(company);
      if (!parsed.env) continue;

      if (
        (parsed.env === 'PROD' && !applyToProd) ||
        (parsed.env === 'SB' && !applyToSb) ||
        (parsed.env === 'RP' && !applyToRp) ||
        (parsed.env === 'TSTDRV' && !applyToTstdrv)
      ) {
        continue;
      }

      const badge = item.querySelector('span[data-widget="Badge"]') as HTMLElement | null;
      if (!badge) continue;
      const textNode = badge.querySelector('span');
      rememberBadge(badge, textNode);
      activeBridge?.mark(badge);
      badge.setAttribute('data-nsp-env', parsed.env);
      if (textNode) {
        textNode.textContent = parsed.label;
      }
    }
  }
}

function runPasses(): void {
  const targetWindow = activeDocument?.defaultView;
  if (!targetWindow) return;
  annotatePopovers();
  cancelDeferredPasses?.();
  cancelDeferredPasses = scheduleDeferredPass(() => annotatePopovers(), undefined, targetWindow);
}

function installAccountBadgeColorListeners(root: Document): void {
  const Observer = root.defaultView?.MutationObserver ?? MutationObserver;
  documentObserver = new Observer((mutations) => {
    if (!enabled || !mutationIncludesAccountSwitcherNode(mutations)) return;
    runPasses();
  });

  documentObserver.observe(root.body, {
    childList: true,
    subtree: true,
  });

  const onInteraction = (event: Event) => {
    if (!enabled) return;
    const target = event.target as Element | null;
    if (!target || !isRoleMenuTrigger(target)) return;
    runPasses();
  };

  root.addEventListener('click', onInteraction, true);
  root.addEventListener('mouseover', onInteraction, true);

  (installAccountBadgeColorListeners as unknown as { cleanup?: () => void }).cleanup = () => {
    root.removeEventListener('click', onInteraction, true);
    root.removeEventListener('mouseover', onInteraction, true);
  };
}

function uninstallAccountBadgeColorListeners(): void {
  const cleanup = (installAccountBadgeColorListeners as unknown as { cleanup?: () => void }).cleanup;
  cleanup?.();
  (installAccountBadgeColorListeners as unknown as { cleanup?: () => void }).cleanup = undefined;

  documentObserver?.disconnect();
  documentObserver = null;
}

function clearAttrs(root: Document | null): void {
  void root;
  restoreBadges();
  activeBridge?.destroy();
  activeBridge = null;
}

function disableAccountBadgeColorsRuntime(): void {
  enabled = false;
  cancelDeferredPasses?.();
  cancelDeferredPasses = undefined;
  uninstallAccountBadgeColorListeners();
  clearAttrs(activeDocument);
  activeDocument = null;
  activeHostname = '';
  applyToProd = DEFAULT_SETTINGS.applyToProd;
  applyToSb = DEFAULT_SETTINGS.applyToSb;
  applyToRp = DEFAULT_SETTINGS.applyToRp;
  applyToTstdrv = DEFAULT_SETTINGS.applyToTstdrv;
}

function configureAccountBadgeColorsRuntime(context: FeatureContext): void {
  const root = context.uiAdapter?.hostDocument ?? document;
  let hostname = root.location.hostname;
  try {
    hostname = new URL(context.url, root.location.href).hostname;
  } catch {
    // The host document remains the authoritative fallback for malformed URLs.
  }

  activeDocument = root;
  activeHostname = hostname;
  applyToProd = resolveBooleanSetting(context.settings, 'applyToProd', DEFAULT_SETTINGS.applyToProd);
  applyToSb = resolveBooleanSetting(context.settings, 'applyToSb', DEFAULT_SETTINGS.applyToSb);
  applyToRp = resolveBooleanSetting(context.settings, 'applyToRp', DEFAULT_SETTINGS.applyToRp);
  applyToTstdrv = resolveBooleanSetting(context.settings, 'applyToTstdrv', DEFAULT_SETTINGS.applyToTstdrv);
}

const entry: FeatureEntry = {
  onEnable(context) {
    disableAccountBadgeColorsRuntime();
    enabled = true;
    configureAccountBadgeColorsRuntime(context);
    ensureAccountBadgeColorStyles(activeDocument!);
    installAccountBadgeColorListeners(activeDocument!);
    runPasses();
    context.scope?.add(disableAccountBadgeColorsRuntime);
  },
  onDisable() {
    disableAccountBadgeColorsRuntime();
  },
  onPageLoad(context) {
    const nextDocument = context.uiAdapter?.hostDocument ?? document;
    if (activeDocument !== nextDocument) {
      disableAccountBadgeColorsRuntime();
      enabled = true;
      configureAccountBadgeColorsRuntime(context);
      ensureAccountBadgeColorStyles(activeDocument!);
      installAccountBadgeColorListeners(activeDocument!);
    } else {
      configureAccountBadgeColorsRuntime(context);
      ensureAccountBadgeColorStyles(nextDocument);
    }
    runPasses();
  },
};

export default entry;
