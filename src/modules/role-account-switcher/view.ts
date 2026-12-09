import {
  compareResolvedGroups,
  createDefaultAccountSwitcherGroupingConfig,
  orderBucketKeys,
  resolveAccountDisplayLabel,
  resolveConfiguredGroup,
  type AccountSwitcherGroupingConfigV1,
} from '../account-switcher-grouping/config';
import { getAccountEnvironmentSortPriority, type GroupInfo } from '../account-switcher-shared';
import type { ResolvedAccountSwitcherCollapsePolicy } from '../account-switcher-collapse/config';
import type {
  RoleAccountSwitcherEntryV2,
  RoleAccountSwitcherSnapshotV3,
} from './model';
import { createSvgIcon } from '../../core/icons/svg-icon';
import type { IconName } from '../../core/icons/icon-registry';

export type RoleAccountSwitcherViewStatus = 'loading' | 'refreshing' | 'ready' | 'warning';

export interface RoleAccountSwitcherPresentation {
  readonly colorBadges: boolean;
  readonly showAccountIds: boolean;
  readonly showEnvironmentBadges: boolean;
}

export interface RoleAccountSwitcherViewOptions {
  readonly collapsePolicy: ResolvedAccountSwitcherCollapsePolicy;
  readonly groupingConfig?: AccountSwitcherGroupingConfigV1 | null;
  readonly onClose: () => void;
  readonly onFavoriteToggle: (groupKey: string) => void;
  readonly onGroupMove: (groupKey: string, bucketKey: string) => void;
  readonly onLaunchAskOracle?: () => void;
  readonly onNavigate: (entry: RoleAccountSwitcherEntryV2 | { href: string; kind: 'logout' | 'my-roles' }) => void;
  readonly onPreferredWidth?: (width: number) => void;
  readonly onSwitchToNetSuiteNext?: () => void;
  readonly onUseNative: () => void;
  readonly optionsHref: string;
  readonly presentation: RoleAccountSwitcherPresentation;
}

const STYLE = `
:host {
  display: block;
  box-sizing: border-box;
  --rds-color-surface-neutral-0: #ffffff;
  --rds-color-surface-neutral-10: #fbf9f8;
  --rds-color-surface-neutral-20: #f5f4f2;
  --rds-color-surface-neutral-30: #f1efed;
  --rds-color-text-primary: #161513;
  --rds-color-text-secondary: rgba(22, 21, 19, .70);
  --rds-color-border-divider: rgba(22, 21, 19, .12);
  --rds-color-border-enabled: rgba(22, 21, 19, .50);
  --rds-color-overlay-hover: rgba(22, 21, 19, .08);
  --rds-color-overlay-active: rgba(22, 21, 19, .16);
  --rds-color-selected-surface: #e4f1f7;
  --rds-color-selected-border: #227e9e;
  --rds-color-info-strong: #00688c;
  --rds-color-warning-strong: #8f520a;
  --rds-color-badge-prod: #4b5563;
  --rds-color-badge-sb: #af9553;
  --rds-color-badge-rp: #64748b;
  --rds-color-badge-tstdrv: #c7372f;
  --rds-color-badge-qa: #a96f4d;
  --rds-color-badge-dm: #437c94;
  --rds-color-badge-other: #64748b;
  --rds-color-badge-text: #ffffff;
  --rds-space-4: 4px;
  --rds-space-8: 8px;
  --rds-space-12: 12px;
  --rds-space-16: 16px;
  --rds-radius-xs: 2px;
  --rds-radius-sm: 4px;
  --rds-radius-md: 6px;
  --rds-radius-lg: 8px;
  --rds-shadow-md: 0 6px 12px rgba(0, 0, 0, .20);
  color: var(--rds-color-text-primary);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
  font-size: 13.75px;
  line-height: 16px;
}
* { box-sizing: border-box; }
button, input, select, a { font: inherit; }
.shell {
  width: min(var(--switcher-preferred-width, 430px), calc(100vw - 16px));
  max-height: var(--switcher-available-height, calc(100vh - 16px));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: var(--rds-color-text-primary);
  background: var(--rds-color-surface-neutral-0);
  border: 1px solid var(--rds-color-border-divider);
  border-radius: var(--rds-radius-md);
  box-shadow: var(--rds-shadow-md);
}
.shell.has-logout { /* flex handles dynamic row visibility naturally */ }
.logout-row { flex:0 0 auto; width:100%; min-height:36px; display:flex; align-items:center; justify-content:space-between; gap:var(--rds-space-8); padding:var(--rds-space-4) var(--rds-space-12); border:0; border-bottom:1px solid var(--rds-color-border-divider); color:var(--rds-color-text-primary); background:var(--rds-color-surface-neutral-0); text-align:left; cursor:pointer; }
.logout-row:hover { background:var(--rds-color-overlay-hover); }
.logout-row:active { background:var(--rds-color-overlay-active); }
.logout-row svg { width:18px; height:18px; color:var(--rds-color-text-secondary); }
.banners { flex:0 0 auto; display:flex; flex-direction:column; border-bottom:1px solid var(--rds-color-border-divider); background:#1a2f3f; }
.banner { width:100%; min-height:46px; display:flex; align-items:center; justify-content:space-between; gap:var(--rds-space-12); padding:8px var(--rds-space-12); border:0; border-radius:0; text-align:left; cursor:pointer; color:#ffffff; transition:background-color 100ms ease; }
.banner-ask-oracle { background:#06485f; border-bottom:1px solid rgba(255, 255, 255, .15); }
.banner-ask-oracle:hover { background:#085975; }
.banner-ask-oracle:active { background:#043647; }
.banner-next { background:#1a2f3f; }
.banner-next:hover { background:#233d52; }
.banner-next:active { background:#13222e; }
.banner-body { min-width:0; flex:1; display:flex; flex-direction:column; gap:2px; }
.banner-title { font-size:13.5px; line-height:16px; font-weight:700; color:#ffffff; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.banner-subtitle { font-size:11.5px; line-height:15px; font-weight:400; color:rgba(255, 255, 255, .82); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.banner-icon { flex:0 0 auto; display:flex; align-items:center; gap:4px; color:#ffffff; }
.banner-icon svg { width:18px; height:18px; color:#ffffff; }
.banner-icon .banner-ext-icon { width:13px; height:13px; opacity:.7; }
.width-measure { position:absolute; visibility:hidden; pointer-events:none; white-space:nowrap; font-size:13.75px; line-height:16px; font-weight:600; }
.header { display:flex; align-items:center; gap:var(--rds-space-8); min-height:44px; padding:var(--rds-space-4) var(--rds-space-8) var(--rds-space-4) var(--rds-space-12); border-bottom:1px solid var(--rds-color-border-divider); background:var(--rds-color-surface-neutral-20); }
.context-rail { width:4px; height:24px; border-radius:var(--rds-radius-xs); background:var(--rds-color-selected-border); }
.context { min-width:0; flex:1; }
.eyebrow { color:var(--rds-color-text-secondary); font-size:12px; line-height:16px; font-weight:400; }
.context-title { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:14px; line-height:16px; font-weight:700; }
.icon-button { display:grid; place-items:center; width:28px; height:28px; padding:0; border:1px solid transparent; border-radius:var(--rds-radius-sm); color:var(--rds-color-text-secondary); background:transparent; cursor:pointer; }
.icon-button:hover { background:var(--rds-color-overlay-hover); color:var(--rds-color-text-primary); }
.icon-button:active { background:var(--rds-color-overlay-active); }
.search-wrap { position:relative; padding:var(--rds-space-8) var(--rds-space-12); background:var(--rds-color-surface-neutral-0); }
.search-icon { position:absolute; left:22px; top:16px; width:16px; height:16px; color:var(--rds-color-text-secondary); pointer-events:none; }
.search { width:100%; height:32px; padding:var(--rds-space-4) 32px var(--rds-space-4) 32px; border:1px solid var(--rds-color-border-enabled); border-radius:var(--rds-radius-sm); color:var(--rds-color-text-primary); background:var(--rds-color-surface-neutral-0); outline:none; }
.search:focus { border-color:var(--rds-color-selected-border); box-shadow:0 0 0 1px var(--rds-color-selected-border); }
.clear { position:absolute; right:16px; top:10px; }
.status { min-height:24px; padding:var(--rds-space-4) var(--rds-space-12); border-top:1px solid var(--rds-color-border-divider); color:var(--rds-color-text-secondary); font-size:12px; line-height:16px; }
.status[data-state="ready"] { display:none; }
.status[data-tone="warning"] { color:var(--rds-color-warning-strong); }
.status-row { display:flex; align-items:center; gap:var(--rds-space-4); }
.spinner { width:12px; height:12px; border:2px solid var(--rds-color-border-divider); border-top-color:var(--rds-color-info-strong); border-radius:50%; animation:spin .7s linear infinite; }
@keyframes spin { to { transform:rotate(360deg); } }
.content { flex: 1 1 auto; min-height: 64px; overflow:auto; overscroll-behavior:contain; padding:0; background:var(--rds-color-surface-neutral-10); scrollbar-gutter:stable; }
.section { margin:0; border-top:1px solid var(--rds-color-border-divider); }
.section-title { min-height:24px; display:flex; align-items:center; justify-content:space-between; gap:var(--rds-space-8); margin:0; padding:var(--rds-space-4) var(--rds-space-12); color:var(--rds-color-text-secondary); background:var(--rds-color-surface-neutral-20); font-size:12px; line-height:16px; font-weight:700; letter-spacing:.01em; text-transform:uppercase; }
.section-count { flex:0 0 auto; font-weight:400; }
.context-separator { height:var(--rds-space-8); border-top:1px solid var(--rds-color-border-divider); border-bottom:1px solid var(--rds-color-border-divider); background:var(--rds-color-surface-neutral-30); }
.accounts-toggle { width:100%; min-height:32px; display:flex; align-items:center; gap:var(--rds-space-8); padding:var(--rds-space-4) var(--rds-space-12); border:0; border-top:1px solid var(--rds-color-border-divider); color:var(--rds-color-text-primary); background:var(--rds-color-surface-neutral-20); text-align:left; cursor:pointer; }
.accounts-toggle:hover { background:var(--rds-color-overlay-hover); }
.accounts-toggle .chevron { transform:rotate(0); }
.accounts-toggle[aria-expanded="true"] .chevron { transform:rotate(90deg); }
.accounts-label { flex:1; font-size:12px; line-height:16px; font-weight:700; letter-spacing:.01em; text-transform:uppercase; }
.accounts-count { color:var(--rds-color-text-secondary); font-size:12px; }
.accounts-content { background:var(--rds-color-surface-neutral-10); }
.entry, .group-header { width:100%; min-height:32px; display:flex; align-items:center; gap:var(--rds-space-8); border:0; border-radius:0; color:var(--rds-color-text-primary); background:transparent; text-align:left; text-decoration:none; cursor:pointer; }
.entry { padding:var(--rds-space-4) var(--rds-space-8) var(--rds-space-4) var(--rds-space-12); border-left:4px solid transparent; }
.entry-row { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; border-top:1px solid var(--rds-color-border-divider); }
.entry-row > .entry { min-width:0; }
.copy-account { width:28px; height:28px; margin-right:var(--rds-space-4); opacity:0; }
.entry-row:hover .copy-account, .copy-account:focus-visible { opacity:1; }
.copy-account svg { width:14px; height:14px; }
.entry:hover, .group-header:hover { background:var(--rds-color-overlay-hover); }
.entry:active, .group-header:active { background:var(--rds-color-overlay-active); }
.entry[data-active="true"] { border-left-color:var(--rds-color-selected-border); background:var(--rds-color-selected-surface); }
.active-check { width:16px; height:16px; flex:0 0 auto; color:var(--rds-color-selected-border); }
.entry-main { min-width:0; flex:1; display:flex; align-items:center; gap:var(--rds-space-8); white-space:nowrap; }
.entry-label { display:block; min-width:0; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:600; }
.entry-meta { display:block; flex:0 0 auto; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--rds-color-text-secondary); font-size:12px; line-height:16px; }
.badge { display:inline-flex; align-items:center; justify-content:center; flex:0 0 46px; width:46px; min-width:46px; max-width:46px; height:22px; padding:0; border:0; border-radius:var(--rds-radius-sm); color:var(--rds-color-badge-text); background:var(--rds-color-badge-prod); font-size:11px; line-height:16px; font-weight:700; text-align:center; white-space:nowrap; }
.badge[data-env="SB"] { background:var(--rds-color-badge-sb); }
.badge[data-env="RP"] { background:var(--rds-color-badge-rp); }
.badge[data-env="TSTDRV"] { background:var(--rds-color-badge-tstdrv); }
.badge[data-env="QA"] { background:var(--rds-color-badge-qa); }
.badge[data-env="DM"] { background:var(--rds-color-badge-dm); }
.badge[data-env="OTHER"] { background:var(--rds-color-badge-other); }
.group { margin:0; border:0; border-top:1px solid var(--rds-color-border-divider); background:var(--rds-color-surface-neutral-0); }
.group[data-favorite="true"] > .group-header { background:var(--rds-color-selected-surface); }
.group > .group-header { display:grid; grid-template-columns:minmax(0,1fr) 24px 20px; align-items:center; padding:0; }
.group-header > .group-header { display:flex; padding:var(--rds-space-4) var(--rds-space-4) var(--rds-space-4) var(--rds-space-8); }
.chevron { width:16px; height:16px; flex:0 0 auto; transition:transform 120ms ease; }
.group[data-expanded="true"] .chevron { transform:rotate(90deg); }
.group-title { min-width:0; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:700; }
.group-count { color:var(--rds-color-text-secondary); font-size:12px; }
.favorite { width:20px; height:20px; margin:0; color:var(--rds-color-text-secondary); opacity:0; }
.favorite svg { width:12px; height:12px; }
.group:hover .favorite, .favorite:focus-visible, .favorite[aria-pressed="true"] { opacity:1; }
.favorite[aria-pressed="true"] { color:var(--rds-color-warning-strong); }
.group-move { width:24px; height:24px; margin:0; padding:0; border:1px solid transparent; border-radius:var(--rds-radius-sm); color:transparent; background-color:transparent; background-repeat:no-repeat; background-position:center; background-size:12px 12px; cursor:pointer; opacity:.55; appearance:none; background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23565450' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 7h7l2 2h9v10H3z'/%3E%3Cpath d='m12 12 2 2 2-2M14 14V9'/%3E%3C/svg%3E"); }
.group-move option { color:var(--rds-color-text-primary); background:var(--rds-color-surface-neutral-0); }
.group:hover .group-move, .group-move:focus-visible { opacity:1; }
.group-move:hover { border-color:var(--rds-color-border-divider); background-color:var(--rds-color-overlay-hover); }
.group-items { padding:0 0 0 var(--rds-space-12); background:var(--rds-color-surface-neutral-10); }
.current-account-section { background:var(--rds-color-surface-neutral-10); }
.current-account-family.group { margin:var(--rds-space-8) var(--rds-space-12); overflow:hidden; border:1px solid var(--rds-color-border-divider); border-left:4px solid var(--rds-color-selected-border); border-radius:var(--rds-radius-sm); }
.current-account-family > .group-header { border-top:0; background:var(--rds-color-surface-neutral-20); }
.current-account-family .group-items { padding-left:0; background:var(--rds-color-surface-neutral-0); }
.current-account-family .group-items .entry-row:first-child { border-top:1px solid var(--rds-color-border-divider); }
.current-account-family .group-title-icon { width:16px; height:16px; flex:0 0 auto; color:var(--rds-color-text-secondary); }
.empty { padding:var(--rds-space-16); color:var(--rds-color-text-secondary); text-align:center; }
.skeleton { padding:var(--rds-space-4) var(--rds-space-12); }
.skeleton-line { height:32px; margin:var(--rds-space-4) 0; border-radius:var(--rds-radius-sm); background:linear-gradient(90deg,#ece9e5 20%,#f7f6f4 45%,#ece9e5 70%); background-size:220% 100%; animation:shimmer 1.2s ease-in-out infinite; }
@keyframes shimmer { from { background-position:100% 0; } to { background-position:-100% 0; } }
.footer { min-height:36px; display:flex; align-items:center; gap:var(--rds-space-8); padding:var(--rds-space-4) var(--rds-space-8); border-top:1px solid var(--rds-color-border-divider); background:var(--rds-color-surface-neutral-20); }
.footer-link, .native-link { min-height:28px; display:inline-flex; align-items:center; padding:var(--rds-space-4) var(--rds-space-8); border:0; border-radius:var(--rds-radius-sm); color:var(--rds-color-info-strong); background:transparent; font-weight:600; text-decoration:none; cursor:pointer; }
.footer-link:hover, .native-link:hover { background:var(--rds-color-overlay-hover); }
.native-link { margin-left:auto; color:var(--rds-color-text-secondary); font-size:12px; }
[hidden] { display:none !important; }
button:focus-visible, select:focus-visible, a:focus-visible { outline:2px solid var(--rds-color-selected-border); outline-offset:-2px; }
@media (max-width: 520px) { .shell { width:calc(100vw - 12px); max-height:var(--switcher-available-height, calc(100vh - 12px)); border-radius:var(--rds-radius-md); } }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration:.001ms !important; animation-iteration-count:1 !important; transition-duration:.001ms !important; } }
`;

type GroupView = {
  bucketKey: string;
  bucketLabel: string;
  entries: RoleAccountSwitcherEntryV2[];
  favorite: boolean;
  groupKey: string;
  label: string;
  orderIndex: number;
};

function svgPath(name: IconName, className = ''): SVGSVGElement {
  const svg = createSvgIcon(document, name, { size: 16 });
  if (className) svg.setAttribute('class', className);
  return svg;
}

function normalizedSearch(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function groupingForSnapshot(snapshot: RoleAccountSwitcherSnapshotV3, config: AccountSwitcherGroupingConfigV1): GroupView[] {
  const groups = new Map<string, GroupView>();
  for (const entry of snapshot.entries.filter((candidate) => candidate.kind === 'account')) {
    const group: GroupInfo = { key: entry.groupKey, label: entry.groupLabel };
    const resolved = resolveConfiguredGroup(group, config);
    const current = groups.get(resolved.groupKey) ?? {
      bucketKey: resolved.bucketKey,
      bucketLabel: resolved.bucketLabel,
      entries: [],
      favorite: config.favorites.includes(resolved.groupKey),
      groupKey: resolved.groupKey,
      label: resolved.label,
      orderIndex: resolved.orderIndex,
    };
    current.entries.push(entry);
    groups.set(resolved.groupKey, current);
  }
  for (const group of groups.values()) {
    group.entries.sort((a, b) => {
      const priorityDiff = getAccountEnvironmentSortPriority(a.environment) -
        getAccountEnvironmentSortPriority(b.environment);
      if (priorityDiff !== 0) return priorityDiff;
      return (a.accountId ?? a.label).localeCompare(b.accountId ?? b.label, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    });
  }
  return Array.from(groups.values()).sort((a, b) => compareResolvedGroups(a, b, config));
}

function movableBuckets(config: AccountSwitcherGroupingConfigV1): Array<{ key: string; label: string }> {
  const keys = new Set([
    'default',
    ...config.bucketOrder,
    ...Object.keys(config.labels),
    ...Object.values(config.bucketAssignments),
  ]);
  keys.delete('current');
  keys.delete('other');
  return orderBucketKeys(keys, config).map((key) => ({
    key,
    label: config.labels[key] ?? (key === 'default' ? 'Default' : key.toUpperCase()),
  }));
}

export class RoleAccountSwitcherView {
  readonly shadow: ShadowRoot;
  private readonly options: RoleAccountSwitcherViewOptions;
  private presentation: RoleAccountSwitcherPresentation;
  private config: AccountSwitcherGroupingConfigV1;
  private snapshot: RoleAccountSwitcherSnapshotV3 | null = null;
  private expandedGroups = new Set<string>();
  private accountsExpanded: boolean;
  private root: HTMLDivElement;
  private content: HTMLDivElement;
  private search: HTMLInputElement;
  private status: HTMLDivElement;
  private contextTitle: HTMLDivElement;
  private footer: HTMLElement;

  private updatePreferredWidth(snapshot: RoleAccountSwitcherSnapshotV3): void {
    const accountLabels = snapshot.entries
      .filter((entry) => entry.kind === 'account')
      .map((entry) => this.getEntryDisplayLabel(entry).trim())
      .filter(Boolean);
    const longestLabel = accountLabels.reduce(
      (longest, label) => label.length > longest.length ? label : longest,
      '',
    );
    if (!longestLabel) return;

    const measure = document.createElement('span');
    measure.className = 'width-measure';
    measure.textContent = longestLabel;
    this.root.append(measure);
    const measuredLabelWidth = measure.scrollWidth || longestLabel.length * 8;
    measure.remove();

    // Account ID, badge, copy action, row padding, group controls and scrollbar allowance.
    const chromeAllowance = this.presentation.showAccountIds ? 220 : 132;
    const preferredWidth = Math.min(640, Math.max(400, Math.ceil((measuredLabelWidth + chromeAllowance) / 4) * 4));
    this.root.style.setProperty('--switcher-preferred-width', `${preferredWidth}px`);
    this.options.onPreferredWidth?.(preferredWidth);
  }

  constructor(host: HTMLElement, options: RoleAccountSwitcherViewOptions) {
    this.options = options;
    this.accountsExpanded = options.collapsePolicy.popover.otherAccounts === 'expanded';
    this.presentation = options.presentation;
    this.config = options.groupingConfig ?? createDefaultAccountSwitcherGroupingConfig();
    this.shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    this.shadow.innerHTML = '';
    const style = document.createElement('style');
    style.textContent = STYLE;
    this.shadow.append(style);
    this.root = document.createElement('div');
    this.root.className = 'shell';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Switch role or account');
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = `
      <button class="logout-row" data-logout type="button" hidden><span>Log Out</span></button>
      <div class="banners" data-banners hidden>
        <button class="banner banner-ask-oracle" data-ask-oracle data-nsp-nav="1" type="button" hidden>
          <div class="banner-body">
            <span class="banner-title">Launch Ask Oracle</span>
            <span class="banner-subtitle">Experience NetSuite's AI-powered assistant</span>
          </div>
          <span class="banner-icon" data-banner-icon="ask-oracle" aria-hidden="true"></span>
        </button>
        <button class="banner banner-next" data-switch-next data-nsp-nav="1" type="button" hidden>
          <div class="banner-body">
            <span class="banner-title">Switch to NetSuite Next</span>
            <span class="banner-subtitle">Put AI to work for your business</span>
          </div>
          <span class="banner-icon" data-banner-icon="switch-next" aria-hidden="true"></span>
        </button>
      </div>
      <header class="header"><span class="context-rail"></span><div class="context"><div class="eyebrow">Role &amp; Account Switcher</div><div class="context-title">Current context</div></div><button class="icon-button close" type="button" aria-label="Close"></button></header>
      <div class="search-wrap"><input class="search" type="search" aria-label="Search roles and accounts" placeholder="Search roles, accounts or environments…"><button class="icon-button clear" type="button" aria-label="Clear search" hidden></button></div>
      <div class="status" role="status" aria-live="polite"></div>
      <div class="content"></div>
      <footer class="footer"></footer>`;
    this.shadow.append(this.root);
    this.content = this.root.querySelector('.content')!;
    this.search = this.root.querySelector('.search')!;
    this.status = this.root.querySelector('.status')!;
    this.contextTitle = this.root.querySelector('.context-title')!;
    this.footer = this.root.querySelector('.footer')!;
    this.root.querySelector('[data-logout]')!.append(svgPath('external-link'));
    this.root.querySelector('[data-banner-icon="ask-oracle"]')!.append(
      svgPath('sparkles'),
      svgPath('external-link', 'banner-ext-icon'),
    );
    this.root.querySelector('[data-banner-icon="switch-next"]')!.append(
      svgPath('rocket'),
      svgPath('chevron-right', 'banner-ext-icon'),
    );
    this.root.querySelector('.close')!.append(svgPath('close'));
    this.root.querySelector('.clear')!.append(svgPath('close'));
    this.root.querySelector('.search-wrap')!.prepend(svgPath('search', 'search-icon'));
    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('change', this.onChange);
    this.root.addEventListener('keydown', this.onKeyDown);
    this.search.addEventListener('input', this.onSearch);
    this.renderSkeleton();
  }

  focus(): void {
    this.search.focus({ preventScroll: true });
  }

  setStatus(status: RoleAccountSwitcherViewStatus, message?: string): void {
    this.root.setAttribute('aria-busy', status === 'loading' || status === 'refreshing' ? 'true' : 'false');
    this.status.dataset.state = status;
    this.status.setAttribute('aria-atomic', 'true');
    const nextSwitch = this.root.querySelector<HTMLButtonElement>('[data-switch-next]');
    if (nextSwitch) nextSwitch.disabled = status === 'loading' || status === 'refreshing';
    this.status.dataset.tone = status === 'warning' ? 'warning' : 'neutral';
    this.status.replaceChildren();
    const row = document.createElement('div');
    row.className = 'status-row';
    if (status === 'loading' || status === 'refreshing') {
      const spinner = document.createElement('span');
      spinner.className = 'spinner';
      spinner.setAttribute('aria-hidden', 'true');
      row.append(spinner);
    }
    row.append(document.createTextNode(message ?? ({
      loading: 'Loading your NetSuite roles…',
      refreshing: 'Refreshing from NetSuite…',
      ready: 'Up to date',
      warning: 'The latest NetSuite data could not be loaded.',
    } satisfies Record<RoleAccountSwitcherViewStatus, string>)[status]));
    this.status.append(row);
  }

  updatePresentation(presentation: RoleAccountSwitcherPresentation): void {
    this.presentation = presentation;
    if (this.snapshot) {
      this.updatePreferredWidth(this.snapshot);
      this.renderEntries();
    }
  }

  updateGroupingConfig(config: AccountSwitcherGroupingConfigV1): void {
    this.config = config;
    if (this.snapshot) {
      this.updatePreferredWidth(this.snapshot);
      this.renderEntries();
    }
  }

  update(snapshot: RoleAccountSwitcherSnapshotV3, status: RoleAccountSwitcherViewStatus = 'ready'): void {
    const focusedId = (this.shadow.activeElement as HTMLElement | null)?.dataset.entryId;
    this.snapshot = snapshot;
    const logout = this.root.querySelector<HTMLButtonElement>('[data-logout]')!;
    logout.hidden = !snapshot.logoutHref;
    this.root.classList.toggle('has-logout', Boolean(snapshot.logoutHref));
    const banners = this.root.querySelector<HTMLElement>('[data-banners]')!;
    const askOracle = this.root.querySelector<HTMLButtonElement>('[data-ask-oracle]')!;
    const switchNext = this.root.querySelector<HTMLButtonElement>('[data-switch-next]')!;
    const showAsk = Boolean(snapshot.hasAskOracle);
    const showNext = Boolean(snapshot.hasNextSwitch);
    askOracle.hidden = !showAsk;
    switchNext.hidden = !showNext;
    banners.hidden = !showAsk && !showNext;
    this.updatePreferredWidth(snapshot);
    this.contextTitle.textContent = snapshot.context.accountId
      ? `${snapshot.context.label} · ${snapshot.context.accountId}`
      : snapshot.context.label;
    this.renderEntries();
    // A cached snapshot is useful immediately, but the native menu remains
    // the authoritative escape hatch while its refresh is still in flight.
    this.renderFooter(status === 'warning' || status === 'refreshing');
    this.setStatus(status);
    if (focusedId) this.shadow.querySelectorAll<HTMLElement>('[data-entry-id]')
      .forEach((entry) => { if (entry.dataset.entryId === focusedId) entry.focus(); });
  }

  dispose(): void {
    this.root.removeEventListener('click', this.onClick);
    this.root.removeEventListener('change', this.onChange);
    this.root.removeEventListener('keydown', this.onKeyDown);
    this.search.removeEventListener('input', this.onSearch);
    this.shadow.replaceChildren();
  }

  private renderSkeleton(): void {
    this.content.innerHTML = '<div class="skeleton" aria-hidden="true"><div class="skeleton-line"></div><div class="skeleton-line"></div><div class="skeleton-line"></div><div class="skeleton-line"></div></div>';
    this.setStatus('loading');
  }

  private renderEntries(): void {
    if (!this.snapshot) return;
    const nextContent = document.createElement('div');
    const roles = this.snapshot.entries.filter((entry) => entry.kind === 'role');
    if (roles.length) nextContent.append(this.createEntrySection('Current roles', roles, roles.length));

    const groups = groupingForSnapshot(this.snapshot, this.config);
    const currentGroups = groups.filter((group) => group.entries.some((entry) => entry.current));
    const otherGroups = groups.filter((group) => !currentGroups.includes(group));
    const buckets = new Map<string, GroupView[]>();
    for (const group of groups) {
      const policy = this.options.collapsePolicy.popover;
      const initiallyExpanded = group.favorite
        ? policy.favoriteGroups === 'expanded'
        : group.entries.some((entry) => entry.current)
          ? policy.currentRelatedAccounts === 'expanded'
          : policy.nonFavoriteGroups === 'expanded';
      if (!this.expandedGroups.has(group.groupKey) && initiallyExpanded) {
        this.expandedGroups.add(group.groupKey);
      }
    }
    if (currentGroups.length) {
      if (roles.length) {
        const separator = document.createElement('div');
        separator.className = 'context-separator';
        separator.setAttribute('aria-hidden', 'true');
        nextContent.append(separator);
      }
      const currentSection = document.createElement('section');
      currentSection.className = 'section current-account-section';
      currentSection.append(this.createSectionTitle('Current account'));
      for (const group of currentGroups) currentSection.append(this.createGroup(group, true));
      nextContent.append(currentSection);
    }
    for (const group of otherGroups) {
      const bucket = buckets.get(group.bucketKey) ?? [];
      bucket.push(group);
      buckets.set(group.bucketKey, bucket);
    }
    const accountsSection = document.createElement('section');
    accountsSection.className = 'accounts-section';
    const accountsToggle = document.createElement('button');
    accountsToggle.type = 'button';
    accountsToggle.className = 'accounts-toggle';
    accountsToggle.dataset.accountsToggle = '1';
    accountsToggle.setAttribute('aria-expanded', String(this.accountsExpanded));
    accountsToggle.append(svgPath('chevron-right', 'chevron'));
    const accountsLabel = document.createElement('span');
    accountsLabel.className = 'accounts-label';
    accountsLabel.textContent = 'Other accounts';
    const accountsCount = document.createElement('span');
    accountsCount.className = 'accounts-count';
    accountsCount.textContent = String(otherGroups.length);
    accountsToggle.append(accountsLabel, accountsCount);
    const accountsContent = document.createElement('div');
    accountsContent.className = 'accounts-content';
    accountsContent.hidden = !this.accountsExpanded;

    for (const bucketKey of orderBucketKeys(buckets.keys(), this.config)) {
      const bucketGroups = buckets.get(bucketKey) ?? [];
      if (!bucketGroups.length) continue;
      const section = document.createElement('section');
      section.className = 'section';
      section.append(this.createSectionTitle(bucketGroups[0].bucketLabel));
      for (const group of bucketGroups) section.append(this.createGroup(group));
      accountsContent.append(section);
    }
    if (otherGroups.length) {
      accountsSection.append(accountsToggle, accountsContent);
      nextContent.append(accountsSection);
    }
    const currentEntries = new Map(
      Array.from(this.content.querySelectorAll<HTMLAnchorElement>('[data-entry-id]'))
        .map((entry) => [entry.dataset.entryId ?? '', entry] as const),
    );
    for (const fresh of Array.from(nextContent.querySelectorAll<HTMLAnchorElement>('[data-entry-id]'))) {
      const current = currentEntries.get(fresh.dataset.entryId ?? '');
      if (!current) continue;
      for (const attribute of Array.from(current.attributes)) current.removeAttribute(attribute.name);
      for (const attribute of Array.from(fresh.attributes)) current.setAttribute(attribute.name, attribute.value);
      current.replaceChildren(...Array.from(fresh.childNodes));
      fresh.replaceWith(current);
    }
    this.content.replaceChildren(...Array.from(nextContent.childNodes));
    this.applySearch();
  }

  private createSectionTitle(titleText: string, count?: number): HTMLHeadingElement {
    const title = document.createElement('h2');
    title.className = 'section-title';
    const label = document.createElement('span');
    label.className = 'section-title-text';
    label.textContent = titleText;
    title.append(label);
    if (count != null) {
      const countNode = document.createElement('span');
      countNode.className = 'section-count';
      countNode.textContent = String(count);
      countNode.setAttribute('aria-label', `${count} roles`);
      title.append(countNode);
    }
    return title;
  }

  private createEntrySection(titleText: string, entries: readonly RoleAccountSwitcherEntryV2[], count?: number): HTMLElement {
    const section = document.createElement('section');
    section.className = 'section roles-section';
    section.append(this.createSectionTitle(titleText, count));
    entries.forEach((entry) => section.append(this.createEntry(entry)));
    return section;
  }

  private createGroup(group: GroupView, currentAccount = false): HTMLElement {
    const wrapper = document.createElement('div');
    const expanded = this.expandedGroups.has(group.groupKey);
    wrapper.className = currentAccount ? 'group current-account-family' : 'group';
    wrapper.dataset.groupKey = group.groupKey;
    wrapper.dataset.favorite = String(group.favorite);
    wrapper.dataset.expanded = String(expanded);
    wrapper.dataset.search = normalizedSearch(`${group.label} ${group.entries.map((entry) => `${entry.label} ${entry.accountId ?? ''} ${entry.environment.label}`).join(' ')}`);

    const header = document.createElement('div');
    header.className = 'group-header';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'group-header';
    toggle.dataset.groupToggle = group.groupKey;
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.append(svgPath('chevron-right', 'chevron'));
    if (currentAccount) toggle.append(svgPath('badge', 'group-title-icon'));
    const label = document.createElement('span');
    label.className = 'group-title';
    label.textContent = group.label;
    const count = document.createElement('span');
    count.className = 'group-count';
    count.textContent = currentAccount
      ? `${group.entries.length} environment${group.entries.length === 1 ? '' : 's'}`
      : String(group.entries.length);
    toggle.append(label, count);
    const favorite = document.createElement('button');
    favorite.type = 'button';
    favorite.className = 'icon-button favorite';
    favorite.dataset.favoriteToggle = group.groupKey;
    favorite.setAttribute('aria-pressed', String(group.favorite));
    favorite.setAttribute('aria-label', group.favorite ? `Remove ${group.label} from favorites` : `Mark ${group.label} as favorite`);
    favorite.append(svgPath('star'));
    const move = document.createElement('select');
    move.className = 'group-move';
    move.dataset.groupMove = group.groupKey;
    move.setAttribute('aria-label', `Move ${group.label} to group`);
    move.title = `Move ${group.label} to another group`;
    for (const bucket of movableBuckets(this.config)) {
      const option = document.createElement('option');
      option.value = bucket.key;
      option.textContent = bucket.label;
      option.selected = bucket.key === group.bucketKey;
      move.append(option);
    }
    header.replaceChildren(toggle, move, favorite);

    const items = document.createElement('div');
    items.className = 'group-items';
    items.hidden = !expanded;
    items.dataset.groupItems = group.groupKey;
    group.entries.forEach((entry) => items.append(this.createEntry(entry)));
    wrapper.append(header, items);
    return wrapper;
  }

  private createEntry(entry: RoleAccountSwitcherEntryV2): HTMLElement {
    const row = document.createElement('div');
    row.className = 'entry-row';
    const link = document.createElement('a');
    link.className = 'entry';
    link.href = entry.href;
    link.dataset.entryId = entry.id;
    const displayLabel = this.getEntryDisplayLabel(entry);
    link.dataset.search = normalizedSearch(`${displayLabel} ${entry.label} ${entry.accountId ?? ''} ${entry.environment.label}`);
    link.dataset.current = String(entry.current);
    link.dataset.active = String(entry.active);
    if (entry.active) link.setAttribute('aria-current', 'true');
    link.dataset.nspNav = '1';
    const main = document.createElement('span');
    main.className = 'entry-main';
    const label = document.createElement('span');
    label.className = 'entry-label';
    label.textContent = displayLabel;
    if (displayLabel !== entry.label) label.title = `NetSuite: ${entry.label}`;
    main.append(label);
    if (this.presentation.showAccountIds && entry.accountId) {
      const meta = document.createElement('span');
      meta.className = 'entry-meta';
      meta.textContent = entry.accountId.replace(/-/g, '_').toUpperCase();
      main.append(meta);
    }
    link.append(main);
    if (this.presentation.showEnvironmentBadges && entry.kind === 'account') {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.dataset.env = this.presentation.colorBadges ? entry.environment.env : 'OTHER';
      badge.textContent = entry.environment.label.replace(/^(SB|RP)(\d+)$/, '$1_$2');
      badge.setAttribute('aria-label', entry.environment.label);
      link.append(badge);
    }
    if (entry.active && entry.kind === 'role') {
      const check = svgPath('check', 'active-check');
      check.setAttribute('aria-hidden', 'true');
      link.append(check);
      link.setAttribute('aria-label', `${displayLabel}, current role`);
    }
    row.append(link);
    if (this.presentation.showAccountIds && entry.kind === 'account' && entry.accountId) {
      const accountId = entry.accountId.replace(/-/g, '_').toUpperCase();
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'icon-button copy-account';
      copy.dataset.copyAccountId = accountId;
      copy.setAttribute('aria-label', `Copy Account ${accountId}`);
      copy.title = `Copy Account ${accountId}`;
      copy.append(svgPath('copy'));
      row.append(copy);
    }
    return row;
  }

  private getEntryDisplayLabel(entry: RoleAccountSwitcherEntryV2): string {
    return entry.kind === 'account'
      ? resolveAccountDisplayLabel(this.config, entry.groupKey, entry.accountId, entry.label)
      : entry.label;
  }

  private renderFooter(warning: boolean): void {
    this.footer.replaceChildren();
    if (this.snapshot?.myRolesHref) {
      const link = document.createElement('a');
      link.className = 'footer-link';
      link.href = this.snapshot.myRolesHref;
      link.textContent = 'View My Roles';
      link.dataset.myRoles = '1';
      link.dataset.nspNav = '1';
      this.footer.append(link);
    }
    if (warning) {
      const native = document.createElement('button');
      native.type = 'button';
      native.className = 'native-link';
      native.dataset.useNative = '1';
      native.textContent = 'Use native menu';
      this.footer.append(native);
    }
    const options = document.createElement('a');
    options.className = 'native-link';
    options.href = this.options.optionsHref;
    options.target = '_blank';
    options.rel = 'noreferrer';
    options.textContent = 'Configure groups';
    options.dataset.nspNav = '1';
    this.footer.append(options);
  }

  private applySearch(): void {
    const query = normalizedSearch(this.search.value);
    const clear = this.root.querySelector('.clear') as HTMLButtonElement;
    clear.hidden = !query;

    const banners = this.root.querySelector<HTMLElement>('[data-banners]');
    const askOracle = this.root.querySelector<HTMLButtonElement>('[data-ask-oracle]');
    const switchNext = this.root.querySelector<HTMLButtonElement>('[data-switch-next]');
    const showAsk = Boolean(this.snapshot?.hasAskOracle);
    const showNext = Boolean(this.snapshot?.hasNextSwitch);

    if (banners && askOracle && switchNext) {
      if (!query) {
        askOracle.hidden = !showAsk;
        switchNext.hidden = !showNext;
        banners.hidden = !showAsk && !showNext;
      } else {
        const askMatch = showAsk && (
          'launch ask oracle experience netsuite ai powered assistant'.includes(query) ||
          query.includes('ask') || query.includes('oracle') || query.includes('ai')
        );
        const nextMatch = showNext && (
          'switch to netsuite next put ai to work for your business'.includes(query) ||
          query.includes('next') || query.includes('switch')
        );
        askOracle.hidden = !askMatch;
        switchNext.hidden = !nextMatch;
        banners.hidden = !askMatch && !nextMatch;
      }
    }

    const accountsToggle = this.content.querySelector<HTMLButtonElement>('[data-accounts-toggle]');
    const accountsContent = this.content.querySelector<HTMLElement>('.accounts-content');
    const accountsSection = this.content.querySelector<HTMLElement>('.accounts-section');
    if (accountsToggle && accountsContent) {
      accountsContent.hidden = query ? false : !this.accountsExpanded;
      accountsToggle.setAttribute('aria-expanded', String(query ? true : this.accountsExpanded));
    }
    for (const group of Array.from(this.content.querySelectorAll<HTMLElement>('.group'))) {
      const matchedEntries = Array.from(group.querySelectorAll<HTMLElement>('.entry'));
      matchedEntries.forEach((entry) => {
        const hidden = Boolean(query && !entry.dataset.search?.includes(query));
        entry.hidden = hidden;
        const row = entry.closest<HTMLElement>('.entry-row');
        if (row) row.hidden = hidden;
      });
      const matched = !query || group.dataset.search?.includes(query) || matchedEntries.some((entry) => !entry.hidden);
      group.hidden = !matched;
      if (query && matched) {
        const items = group.querySelector<HTMLElement>('.group-items');
        if (items) items.hidden = false;
      }
    }
    for (const entry of Array.from(this.content.querySelectorAll<HTMLElement>('.section > .entry-row > .entry'))) {
      const hidden = Boolean(query && !entry.dataset.search?.includes(query));
      entry.hidden = hidden;
      const row = entry.closest<HTMLElement>('.entry-row');
      if (row) row.hidden = hidden;
    }
    for (const section of Array.from(this.content.querySelectorAll<HTMLElement>('.section'))) {
      section.hidden = !Array.from(section.querySelectorAll<HTMLElement>('.entry, .group')).some((node) => !node.hidden);
    }
    if (accountsSection && accountsContent) {
      if (query) {
        const hasMatchingAccounts = Array.from(accountsContent.querySelectorAll<HTMLElement>('.entry, .group')).some((node) => !node.hidden);
        accountsSection.hidden = !hasMatchingAccounts;
      } else {
        accountsSection.hidden = false;
      }
    }
    const separator = this.content.querySelector<HTMLElement>('.context-separator');
    if (separator) {
      const currentSection = this.content.querySelector<HTMLElement>('.current-account-section');
      const rolesSection = this.content.querySelector<HTMLElement>('.roles-section');
      separator.hidden = Boolean(query && (currentSection?.hidden || rolesSection?.hidden));
    }

    const hasVisibleBanner = Boolean(banners && !banners.hidden && (!askOracle?.hidden || !switchNext?.hidden));
    const hasVisibleEntry = Boolean(this.content.querySelector('.entry:not([hidden]), .group:not([hidden])'));

    this.content.querySelectorAll('[data-search-empty]').forEach((node) => node.remove());

    if (query && !hasVisibleEntry && !hasVisibleBanner) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.dataset.searchEmpty = '1';
      empty.textContent = 'No matching roles or accounts';
      this.content.append(empty);
    }
  }

  private onSearch = (): void => this.applySearch();

  private onChange = (event: Event): void => {
    const select = (event.target as Element | null)?.closest<HTMLSelectElement>('[data-group-move]');
    if (!select) return;
    event.stopPropagation();
    this.options.onGroupMove(select.dataset.groupMove ?? '', select.value);
  };

  private onClick = (event: Event): void => {
    const target = event.target as Element | null;
    const close = target?.closest('.close');
    if (close) { event.preventDefault(); this.options.onClose(); return; }
    const clear = target?.closest('.clear');
    if (clear) { event.preventDefault(); this.search.value = ''; this.applySearch(); this.search.focus(); return; }
    const useNative = target?.closest('[data-use-native]');
    if (useNative) { event.preventDefault(); this.options.onUseNative(); return; }
    const askOracle = target?.closest<HTMLButtonElement>('[data-ask-oracle]');
    if (askOracle) {
      event.preventDefault();
      this.options.onLaunchAskOracle?.();
      return;
    }
    const switchNext = target?.closest<HTMLButtonElement>('[data-switch-next]');
    if (switchNext) {
      event.preventDefault();
      this.options.onSwitchToNetSuiteNext?.();
      return;
    }
    const copy = target?.closest<HTMLButtonElement>('[data-copy-account-id]');
    if (copy) {
      event.preventDefault();
      event.stopPropagation();
      const accountId = copy.dataset.copyAccountId ?? '';
      void this.copyAccountId(copy, accountId);
      return;
    }
    const favorite = target?.closest<HTMLButtonElement>('[data-favorite-toggle]');
    if (favorite) { event.preventDefault(); this.options.onFavoriteToggle(favorite.dataset.favoriteToggle ?? ''); return; }
    const accountsToggle = target?.closest<HTMLButtonElement>('[data-accounts-toggle]');
    if (accountsToggle) {
      event.preventDefault();
      this.accountsExpanded = !this.accountsExpanded;
      accountsToggle.setAttribute('aria-expanded', String(this.accountsExpanded));
      const content = this.content.querySelector<HTMLElement>('.accounts-content');
      if (content) content.hidden = !this.accountsExpanded;
      return;
    }
    const toggle = target?.closest<HTMLButtonElement>('[data-group-toggle]');
    if (toggle) {
      event.preventDefault();
      const key = toggle.dataset.groupToggle ?? '';
      const group = toggle.closest<HTMLElement>('.group');
      const items = group?.querySelector<HTMLElement>('.group-items');
      if (!key || !group || !items) return;
      const expanded = group.dataset.expanded !== 'true';
      group.dataset.expanded = String(expanded);
      toggle.setAttribute('aria-expanded', String(expanded));
      items.hidden = !expanded;
      if (expanded) this.expandedGroups.add(key); else this.expandedGroups.delete(key);
      return;
    }
    const myRoles = target?.closest<HTMLAnchorElement>('[data-my-roles]');
    if (myRoles) { event.preventDefault(); this.options.onNavigate({ href: myRoles.getAttribute('href') ?? '', kind: 'my-roles' }); return; }
    const logout = target?.closest<HTMLButtonElement>('[data-logout]');
    if (logout && this.snapshot?.logoutHref) {
      event.preventDefault();
      this.options.onNavigate({ href: this.snapshot.logoutHref, kind: 'logout' });
      return;
    }
    const entryLink = target?.closest<HTMLAnchorElement>('[data-entry-id]');
    if (!entryLink || !this.snapshot) return;
    const entry = this.snapshot.entries.find((candidate) => candidate.id === entryLink.dataset.entryId);
    if (!entry) return;
    event.preventDefault();
    this.options.onNavigate(entry);
  };

  private async copyAccountId(button: HTMLButtonElement, accountId: string): Promise<void> {
    if (!accountId) return;
    try {
      await navigator.clipboard.writeText(accountId);
      button.setAttribute('aria-label', `Copied Account ${accountId}`);
      button.title = `Copied Account ${accountId}`;
      this.setStatus('ready', `Account ${accountId} copied`);
      window.setTimeout(() => {
        if (!button.isConnected) return;
        button.setAttribute('aria-label', `Copy Account ${accountId}`);
        button.title = `Copy Account ${accountId}`;
      }, 1_400);
    } catch {
      this.setStatus('warning', `Could not copy Account ${accountId}`);
    }
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') { event.preventDefault(); this.options.onClose(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const navigable = Array.from(this.shadow.querySelectorAll<HTMLElement>('[data-nsp-nav="1"], [data-group-toggle]'))
      .filter((element) => !element.hidden && element.getClientRects().length > 0);
    if (!navigable.length) return;
    const current = navigable.indexOf(this.shadow.activeElement as HTMLElement);
    let next = current;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = navigable.length - 1;
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % navigable.length;
    if (event.key === 'ArrowUp') next = current <= 0 ? navigable.length - 1 : current - 1;
    event.preventDefault();
    navigable[next]?.focus();
  };
}
