import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { t } from '../../ui/i18n';
import { contentFeatureRegistry } from '../../core/content-feature-registry';
import { launchFeature } from '../../core/content-orchestrator';
import {
  getContextualQuickActions,
  getQuickActionContext,
  getSearchAllCommandsAction,
  type QuickActionDefinition,
  type QuickActionSection,
  type QuickSubActionDefinition,
} from '../../core/quick-actions';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { writeClipboardText } from '../../core/clipboard';
import { extractMenuPath } from '../../core/netsuite/menu-path';
import { getJourneyNativeTarget, getJourneyNextTarget } from '../../core/netsuite/journey-target';
import { getJourneyStandardViewUrl, isJourneyFormUnavailable } from '../transaction-journey-map/next-frame-channel';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import {
  findNativeRecordActionBarTarget,
  getNextRecordRoute,
  getNetSuiteRecordActionContext,
  isNetSuiteNoticePage,
  type NativeRecordActionBarTarget,
} from '../../core/netsuite/record-context';
import {
  executeSavedSearchResultCopy,
  executeSavedSearchResultDownload,
} from '../../core/netsuite/search-results';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { getFeatureToggles } from '../../core/storage/feature-toggles';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { resolveNextDensityTarget } from '../../core/netsuite/next-density-target';
import { createNextCompactDensityControl } from '../../core/ui-kit/next-compact-density-control';
import { getEnvironmentBadgeKind, getEnvironmentBadgePalette } from '../../core/ui-kit/environment-badge';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';

const HOST_ID = 'nsp-contextual-actions-toolbar';
const STYLE_ID = 'nsp-contextual-actions-toolbar-style';
const OBSERVER_ID = 'contextual-actions-toolbar';
const MAX_ACTIONS = 10;
const HOVER_OPEN_DELAY_MS = 120;
const HOVER_CLOSE_DELAY_MS = 220;
const MOUNT_RETRY_DELAY_MS = 250;
const MAX_MOUNT_RETRIES = 24;
const NEXT_ACTION_TOOLBAR = '.ns-ui-toolkit-header__actions oj-toolbar';
const NEXT_WIDE_ACTIONS = NEXT_ACTION_TOOLBAR + ' .ns-ui-toolkit-header-actions__secondary-buttons';
const NEXT_COMPACT_ACTIONS = NEXT_ACTION_TOOLBAR + ' > .ns-ui-toolkit-header-actions__secondary[data-automation-type="header-secondary-actions"]';

function isSupportedSearchResultPath(pathname: string): boolean {
  return /\/app\/common\/search\/(?:adhocsearchresults|savedsearchresults|searchresults|search)\.nl$/i.test(pathname);
}

export interface ToolbarInsertionTarget {
  element: HTMLElement;
  mode: 'after' | 'append';
}

export interface ContextualActionsToolbarDependencies {
  copyText?: (text: string) => Promise<void> | void;
  executeCopy?: (format: 'csv' | 'json', url: string, root: ParentNode) => { text: string; rowCount: number };
  executeDownload?: (format: 'xlsx' | 'csv' | 'json', url: string, root: ParentNode, title?: string) => { filename: string; rowCount: number };
  getActions?: (url: string, root: ParentNode) => QuickActionDefinition[];
  openUrl?: (url: string, target?: string, features?: string) => void;
  runFeatureAction?: (featureId: string, context: FeatureContext) => Promise<{ error?: string; ok: boolean }>;
  subscribe?: typeof subscribeDomMutations;
}

let activeContext: FeatureContext | undefined;
let activeDependencies: ContextualActionsToolbarDependencies = {};
let activeDocument: Document | undefined;
let observedFrame: HTMLIFrameElement | undefined;
let unsubscribeMutations: (() => void) | undefined;
let remountTimer: number | undefined;
let mountRetryTimer: number | undefined;
let mountRetriesRemaining = 0;
let hoverOpenTimer: number | undefined;
let hoverCloseTimer: number | undefined;
let actionCloseTimer: number | undefined;
let popoverLease: OverlayLease | undefined;
let disposeDensityControl: (() => void) | undefined;
let popoverOpenSource: 'hover' | 'click' | undefined;
let lastHoverOpenTime = 0;
let documentPointerListener: ((event: PointerEvent) => void) | undefined;
let documentKeyListener: ((event: KeyboardEvent) => void) | undefined;
let documentViewportListener: ((event: Event) => void) | undefined;
let quickActionRuntimeState = {
  enabledFeatureIds: new Set<string>(),
};

export function getContextualActionsToolbarStyleText(): string {
  return `
#${HOST_ID} {
  --nsp-qat-bg: #ffffff;
  --nsp-qat-hover: #f5f5f5;
  --nsp-qat-active: #e9e9e9;
  --nsp-qat-border: #cfcfcf;
  --nsp-qat-text: #161513;
  --nsp-qat-muted: #5f5b56;
  --nsp-qat-focus: #00688c;
  --nsp-qat-shadow: 0 3px 7px rgba(0, 0, 0, 0.22);
}
#${HOST_ID}[data-nsp-ui-mode="redwood"],
#${HOST_ID}[data-nsp-ui-mode="next"] {
  display: inline-flex;
  font: 14px/1.35 Arial, Helvetica, sans-serif;
  margin: 0 4px;
  position: relative;
  vertical-align: middle;
  align-items: center;
  z-index: 2;
}
#${HOST_ID}[data-nsp-ui-mode="classic"] {
  display: inline-flex;
  font: 600 13px/1 "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
  margin: 0;
  position: relative;
  vertical-align: middle;
  align-items: center;
  list-style: none;
  z-index: 2;
}
td#${HOST_ID} {
  display: table-cell !important;
  vertical-align: middle;
}
td#${HOST_ID}[data-nsp-ui-mode="classic"] {
  padding: 0;
}
td#${HOST_ID}[data-nsp-ui-mode="redwood"],
td#${HOST_ID}[data-nsp-ui-mode="next"] {
  padding: 0 4px;
}
.ns-menu,
.ns-menuitem {
  display: inline-flex;
  align-items: center;
  list-style: none;
  list-style-type: none;
  margin: 0;
  padding: 0;
  border: 0;
}
#${HOST_ID}[data-nsp-ui-mode="classic"] .ns-menu {
  display: inline-flex;
  align-items: center;
  list-style: none;
  margin: 0;
  padding: 0;
}
#${HOST_ID}[data-nsp-ui-mode="classic"] .ns-menuitem {
  display: inline-flex;
  align-items: center;
  list-style: none;
  margin: 0;
  padding: 0;
}
#${HOST_ID}:not([data-nsp-ui-mode="classic"]) .ns-menu,
#${HOST_ID}:not([data-nsp-ui-mode="classic"]) .ns-menuitem {
  display: inline-flex;
  align-items: center;
  list-style: none;
  margin: 0;
  padding: 0;
}
#${HOST_ID} * {
  box-sizing: border-box;
}
#${HOST_ID} .nsp-qat-trigger {
  align-items: center;
  background: transparent;
  border: 0;
  box-shadow: none;
  box-sizing: border-box;
  cursor: pointer;
  display: inline-flex;
  text-decoration: none;
  user-select: none;
  white-space: nowrap;
}
#${HOST_ID}[data-nsp-ui-mode="redwood"] .nsp-qat-trigger,
#${HOST_ID}[data-nsp-ui-mode="next"] .nsp-qat-trigger {
  align-items: center;
  background: var(--nsp-qat-next-btn-bg, #ffffff);
  border: 1px solid var(--nsp-qat-next-btn-border, #c4c2be);
  border-radius: 4px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
  box-sizing: border-box;
  color: var(--nsp-qat-text, #161513);
  cursor: pointer;
  display: inline-flex;
  font: 600 13px/normal "Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  height: 32px;
  min-height: 32px;
  padding: 0 12px;
  gap: 6px;
  text-decoration: none;
  user-select: none;
  white-space: nowrap;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}
#${HOST_ID}[data-nsp-ui-mode="classic"] .nsp-qat-trigger {
  align-items: center;
  background: transparent;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  box-sizing: border-box;
  color: #333333;
  cursor: pointer;
  display: inline-flex;
  font-family: "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 13px;
  font-weight: 600;
  gap: 4px;
  height: 24px;
  line-height: 24px;
  padding: 0 10px;
  text-decoration: none;
  user-select: none;
  white-space: nowrap;
}
#${HOST_ID}[data-nsp-ui-mode="classic"] .nsp-qat-trigger:hover,
#${HOST_ID}[data-nsp-ui-mode="classic"] .nsp-qat-trigger:focus-visible {
  background: #eaf1f7;
  color: #000000;
  outline: none;
}
#${HOST_ID}[data-nsp-ui-mode="classic"] .nsp-qat-trigger[aria-expanded="true"] {
  background: #e0e0e0;
  color: #000000;
}
#${HOST_ID}[data-nsp-ui-mode="redwood"] .nsp-qat-trigger:hover,
#${HOST_ID}[data-nsp-ui-mode="redwood"] .nsp-qat-trigger:focus-visible,
#${HOST_ID}[data-nsp-ui-mode="next"] .nsp-qat-trigger:hover,
#${HOST_ID}[data-nsp-ui-mode="next"] .nsp-qat-trigger:focus-visible {
  background: #f7f6f5;
  border-color: #9e9c98;
  color: #161513;
  outline: none;
}
#${HOST_ID}[data-nsp-ui-mode="redwood"] .nsp-qat-trigger[aria-expanded="true"],
#${HOST_ID}[data-nsp-ui-mode="next"] .nsp-qat-trigger[aria-expanded="true"] {
  background: #eae8e5;
  border-color: #7b7874;
}
#${HOST_ID} .nsp-qat-environment-badge {
  background: var(--nsp-qat-environment-background);
  border: 1px solid var(--nsp-qat-environment-border);
  border-radius: 2px;
  display: inline-block;
  height: 10px;
  margin-left: 2px;
  width: 10px;
  vertical-align: middle;
}
.nsp-qat-popover {
  --nsp-qat-bg: #ffffff;
  --nsp-qat-hover: #f5f5f5;
  --nsp-qat-active: #e9e9e9;
  --nsp-qat-border: #cfcfcf;
  --nsp-qat-text: #161513;
  --nsp-qat-muted: #5f5b56;
  --nsp-qat-focus: #00688c;
  --nsp-qat-shadow: 0 3px 7px rgba(0, 0, 0, 0.22);
  background: var(--nsp-qat-bg);
  border: 1px solid var(--nsp-qat-border);
  border-radius: 3px;
  box-shadow: var(--nsp-qat-shadow);
  color: var(--nsp-qat-text);
  min-width: 252px;
  padding: 6px 0;
  max-height: min(560px, calc(100vh - 20px));
  overflow: auto;
  position: fixed;
  z-index: 30;
}
.nsp-qat-popover .nsp-qat-section-heading {
  color: var(--nsp-qat-muted);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0;
  padding: 8px 12px 4px;
  text-transform: uppercase;
}
.nsp-qat-popover .nsp-qat-context-header {
  background: transparent;
  border: 0;
  border-bottom: 1px solid #eeecea;
  color: var(--nsp-qat-text);
  cursor: pointer;
  display: block;
  font: 600 12px/1.3 "Oracle Sans", Arial, sans-serif;
  padding: 9px 12px;
  text-align: left;
  width: 100%;
}
.nsp-qat-popover .nsp-qat-context-header:focus-visible,
.nsp-qat-popover .nsp-qat-context-header:hover { background: var(--nsp-qat-hover); outline: 2px solid var(--nsp-qat-focus); outline-offset: -2px; }
.nsp-qat-popover .nsp-qat-section + .nsp-qat-section {
  border-top: 1px solid #eeecea;
  margin-top: 5px;
  padding-top: 2px;
}
.nsp-qat-popover .nsp-qat-action {
  align-items: center;
  background: transparent;
  border: 0;
  border-radius: 0;
  color: var(--nsp-qat-text);
  cursor: pointer;
  display: flex;
  font: 14px/1.25 Arial, Helvetica, sans-serif;
  min-height: 28px;
  gap: 8px;
  padding: 7px 12px;
  text-align: left;
  width: 100%;
}
.nsp-qat-popover .nsp-qat-action:hover,
.nsp-qat-popover .nsp-qat-action:focus-visible {
  background: var(--nsp-qat-hover);
  outline: none;
}
.nsp-qat-popover .nsp-qat-action[disabled] {
  cursor: wait;
  opacity: 0.66;
}
.nsp-qat-popover .nsp-qat-action-label {
  color: var(--nsp-qat-text);
  font-weight: 400;
  min-width: 0;
}
.nsp-qat-popover .nsp-qat-action-footer {
  border-top: 1px solid #eeecea;
  margin-top: 5px;
  padding-left: 12px;
}
.nsp-qat-popover .nsp-qat-action-group {
  display: flex;
  flex-direction: column;
  position: relative;
  width: 100%;
}
.nsp-qat-popover .nsp-qat-action-row {
  align-items: center;
  display: flex;
  position: relative;
  width: 100%;
}
.nsp-qat-popover .nsp-qat-action-row:hover,
.nsp-qat-popover .nsp-qat-action-row:focus-within {
  background: var(--nsp-qat-hover);
}
.nsp-qat-popover .nsp-qat-action-main {
  flex: 1 1 auto;
  min-width: 0;
}
.nsp-qat-popover .nsp-qat-action-row:hover .nsp-qat-action-main {
  background: transparent;
}
.nsp-qat-popover .nsp-qat-collapsible-toggle {
  align-items: center;
  background: transparent;
  border: 0;
  border-radius: 2px;
  color: var(--nsp-qat-muted);
  cursor: pointer;
  display: inline-flex;
  flex: 0 0 26px;
  height: 26px;
  justify-content: center;
  margin-right: 6px;
  padding: 0;
  transition: background 0.15s ease, color 0.15s ease;
}
.nsp-qat-popover .nsp-qat-collapsible-toggle:hover {
  background: rgba(0, 0, 0, 0.08);
  color: var(--nsp-qat-text);
}
.nsp-qat-popover .nsp-qat-chevron {
  display: inline-block;
  flex: 0 0 14px;
  height: 14px;
  pointer-events: none;
  transition: transform 0.18s ease;
  width: 14px;
}
.nsp-qat-popover .nsp-qat-action-group.is-expanded .nsp-qat-chevron {
  transform: rotate(180deg);
}
.nsp-qat-popover .nsp-qat-subactions {
  background: rgba(0, 0, 0, 0.02);
  border-left: 2px solid var(--nsp-qat-focus);
  display: none;
  flex-direction: column;
  margin: 1px 8px 3px 20px;
  padding: 2px 0;
}
.nsp-qat-popover .nsp-qat-action-group.is-expanded .nsp-qat-subactions {
  display: flex;
}
.nsp-qat-popover .nsp-qat-subaction {
  align-items: center;
  background: transparent;
  border: 0;
  border-radius: 2px;
  color: var(--nsp-qat-text);
  cursor: pointer;
  display: flex;
  font: 13px/1.25 Arial, Helvetica, sans-serif;
  gap: 8px;
  min-height: 24px;
  padding: 4px 8px;
  text-align: left;
  width: 100%;
}
.nsp-qat-popover .nsp-qat-subaction:hover,
.nsp-qat-popover .nsp-qat-subaction:focus-visible {
  background: var(--nsp-qat-hover);
  outline: none;
}
.nsp-qat-popover .nsp-qat-subaction[disabled] {
  cursor: wait;
  opacity: 0.66;
}
.nsp-qat-popover .nsp-qat-subaction-label {
  color: inherit;
  flex: 1 1 auto;
}
.nsp-qat-popover .nsp-qat-status {
  color: var(--nsp-qat-muted);
  font-size: 11px;
  min-height: 16px;
  padding: 7px 12px 3px;
}
.nsp-qat-popover .nsp-qat-status[data-tone="error"] {
  color: #ba0000;
}
.nsp-qat-popover .nsp-qat-status[data-tone="success"] {
  color: #257a3e;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] {
  --nsp-qat-bg: #ffffff;
  --nsp-qat-hover: #eaf1f7;
  --nsp-qat-active: #dce7f2;
  --nsp-qat-border: #d4d4d4;
  --nsp-qat-text: #333333;
  --nsp-qat-muted: #666666;
  background: #ffffff;
  border: 1px solid #d4d4d4;
  border-radius: 0 0 2px 2px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  font: 400 13px/1.35 "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
  min-width: 220px;
  padding: 4px 0;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-section-heading {
  color: #666666;
  font-family: "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.5px;
  padding: 6px 14px 2px;
  text-transform: uppercase;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-section + .nsp-qat-section {
  border-top: 1px solid #f0f0f0;
  margin-top: 3px;
  padding-top: 2px;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-action {
  align-items: center;
  background: transparent;
  border: 0;
  border-radius: 0;
  color: #333333;
  cursor: pointer;
  display: flex;
  font-family: "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 13px;
  font-weight: 400;
  gap: 8px;
  min-height: 26px;
  padding: 5px 14px;
  text-align: left;
  width: 100%;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-action:hover,
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-action:focus-visible {
  background: #eaf1f7;
  color: #000000;
  outline: none;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-action-label {
  color: inherit;
  font-family: inherit;
  font-size: inherit;
  font-weight: inherit;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-icon {
  color: #555555;
  display: inline-block;
  flex: 0 0 14px;
  height: 14px;
  stroke-width: 1.5;
  width: 14px;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-action:hover .nsp-qat-icon {
  color: #000000;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-status {
  font-family: "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 10px;
  padding: 4px 14px 2px;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-action-footer {
  border-top: 1px solid #f0f0f0;
  margin-top: 3px;
  padding-left: 14px;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-action-row:hover,
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-action-row:focus-within {
  background: #eaf1f7;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-subactions {
  border-left-color: #00688c;
  margin: 1px 8px 3px 22px;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-subaction {
  color: #333333;
  font-family: "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 12px;
  min-height: 22px;
  padding: 3px 8px;
}
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-subaction:hover,
.nsp-qat-popover[data-nsp-ui-mode="classic"] .nsp-qat-subaction:focus-visible {
  background: #dce7f2;
  color: #000000;
}
.nsp-qat-icon {
  fill: none;
  flex: 0 0 16px;
  height: 16px;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.75;
  width: 16px;
}
#${HOST_ID} .nsp-qat-trigger-chevron {
  border: solid currentColor;
  border-width: 0 1.5px 1.5px 0;
  display: inline-block;
  height: 4px;
  margin: -2px 0 0 2px;
  transform: rotate(45deg);
  width: 4px;
  vertical-align: middle;
}
#${HOST_ID}[data-nsp-ui-mode="classic"] .nsp-qat-trigger-chevron {
  border-width: 0 1px 1px 0;
  height: 4px;
  margin: -2px 0 0 4px;
  width: 4px;
  vertical-align: middle;
}
#${HOST_ID} .nsp-qat-trigger[aria-expanded="true"] .nsp-qat-trigger-chevron {
  transform: rotate(-135deg);
  margin: 2px 0 0 2px;
}
#${HOST_ID}[data-nsp-ui-mode="classic"] .nsp-qat-trigger[aria-expanded="true"] .nsp-qat-trigger-chevron {
  transform: rotate(-135deg);
  margin: 2px 0 0 4px;
}
`;
}

function getContextDocument(context: FeatureContext): Document {
  return context.uiAdapter?.contentDocument ?? document;
}

function getDocumentWindow(root: Document): Window {
  return root.defaultView ?? window;
}

function toolbarRoot(host: HTMLElement): ShadowRoot | HTMLElement {
  return host.shadowRoot
    ?? host.querySelector<HTMLElement>('[data-nsp-shadow-surface="contextual-actions-toolbar"]')?.shadowRoot
    ?? host;
}

function toolbarTrigger(host: HTMLElement): HTMLButtonElement | null {
  return toolbarRoot(host).querySelector<HTMLButtonElement>('.nsp-qat-trigger');
}

function ensureContextualActionsToolbarStyle(root: Document): void {
  if (root.getElementById(STYLE_ID)) return;
  const style = root.createElement('style');
  style.id = STYLE_ID;
  style.setAttribute('data-nsp-contextual-actions-toolbar-document-style', '');
  style.textContent = `
td#${HOST_ID}[data-nsp-ui-mode="classic"] {
  display: table-cell;
  vertical-align: middle;
  padding: 0;
  border: 0;
}
#${HOST_ID} {
  vertical-align: middle;
}
#${HOST_ID} > [data-nsp-shadow-surface="contextual-actions-toolbar"] {
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
  height: 100%;
}
.nsp-qat-popover {
  box-sizing: border-box;
}
`;
  (root.head ?? root.documentElement).append(style);
}

function appendContextualActionsToolbarStyle(root: ShadowRoot): void {
  const style = root.ownerDocument.createElement('style');
  style.setAttribute('data-nsp-contextual-actions-toolbar-shadow-style', '');
  style.textContent = getContextualActionsToolbarStyleText()
    .replaceAll(`td#${HOST_ID}[data-nsp-ui-mode="classic"] {\n  display: table-cell;\n  vertical-align: middle;\n  padding: 0;\n}`, '')
    .replace(new RegExp(`(?:td)?#${HOST_ID}:not\\(([^)]+)\\)`, 'g'), ':host(:not($1))')
    .replace(new RegExp(`(?:td)?#${HOST_ID}(\\[[^\\]]+\\])`, 'g'), ':host($1)')
    .replaceAll(`td#${HOST_ID}`, ':host')
    .replaceAll(`#${HOST_ID}`, ':host')
    + `
:host {
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
}
:host([data-nsp-ui-mode="classic"]) {
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
  height: 100%;
}
:host(.nsp-qat-popover) {
  display: block;
  box-sizing: border-box;
  z-index: 20;
}
:host(.nsp-qat-popover) .nsp-qat-popover {
  position: relative;
}
`;
  root.append(style);
}

export function findToolbarInsertionTarget(root: ParentNode = document): ToolbarInsertionTarget | undefined {
  return findNativeRecordActionBarTarget(root) as NativeRecordActionBarTarget | undefined;
}

function appendHostToTarget(host: HTMLElement, target: ToolbarInsertionTarget): void {
  if (target.mode === 'after') {
    const parentTd = target.element.tagName === 'TD' ? target.element : target.element.closest('td');
    if (parentTd && host.tagName === 'TD') {
      parentTd.insertAdjacentElement('afterend', host);
      return;
    }
    target.element.insertAdjacentElement('afterend', host);
    return;
  }
  target.element.append(host);
}

function getActionsForContext(context: FeatureContext, dependencies: ContextualActionsToolbarDependencies): QuickActionDefinition[] {
  const root = getContextDocument(context);
  const url = context.url || root.location.href;
  const getter = dependencies.getActions ?? ((targetUrl, root) => getContextualQuickActions(targetUrl, root, {
    enabledFeatureIds: quickActionRuntimeState.enabledFeatureIds,
    limit: MAX_ACTIONS,
  }));
  return [...getter(url, root), getSearchAllCommandsAction()];
}

async function refreshQuickActionRuntimeState(): Promise<void> {
  const toggles = await getFeatureToggles().catch(() => ({}));
  quickActionRuntimeState = {
    enabledFeatureIds: new Set(Object.entries(toggles).filter(([, enabled]) => enabled).map(([featureId]) => featureId)),
  };
}

async function writeClipboard(text: string, dependencies: ContextualActionsToolbarDependencies): Promise<void> {
  if (dependencies.copyText) {
    await dependencies.copyText(text);
    return;
  }
  await writeClipboardText(text, activeDocument ?? document);
}

function getRecordXmlUrl(urlLike: string): string {
  const url = new URL(urlLike, activeDocument?.location.href ?? location.href);
  url.searchParams.delete('e');
  url.searchParams.set('xml', 'T');
  return url.toString();
}

function openUrl(url: string, dependencies: ContextualActionsToolbarDependencies, target?: string, features?: string): void {
  if (dependencies.openUrl) {
    if (target || features) {
      dependencies.openUrl(url, target, features);
    } else {
      dependencies.openUrl(url);
    }
    return;
  }
  getDocumentWindow(activeDocument ?? document).open(url, target ?? '_blank', features ?? 'noopener');
}

function supportsFineHover(root: Document = activeDocument ?? document): boolean {
  const rootWindow = getDocumentWindow(root);
  return typeof rootWindow.matchMedia === 'function' && rootWindow.matchMedia('(hover: hover) and (pointer: fine)').matches;
}

function clearHoverOpenTimer(): void {
  if (hoverOpenTimer === undefined) return;
  getDocumentWindow(activeDocument ?? document).clearTimeout(hoverOpenTimer);
  hoverOpenTimer = undefined;
}

function clearHoverCloseTimer(): void {
  if (hoverCloseTimer === undefined) return;
  getDocumentWindow(activeDocument ?? document).clearTimeout(hoverCloseTimer);
  hoverCloseTimer = undefined;
}

function clearHoverTimers(): void {
  clearHoverOpenTimer();
  clearHoverCloseTimer();
}

function clearActionCloseTimer(root: Document = activeDocument ?? document): void {
  if (actionCloseTimer === undefined) return;
  getDocumentWindow(root).clearTimeout(actionCloseTimer);
  actionCloseTimer = undefined;
}

function getDirectActionPayload(action: QuickActionDefinition, context: FeatureContext): string {
  const root = getContextDocument(context);
  const url = context.url || root.location.href;
  if (action.kind === 'copy-current-url') return url;
  if (action.kind === 'copy-menu-path') return extractMenuPath(root);
  if (action.kind === 'copy-record-id') {
    const recordId = getQuickActionContext(url, root).recordId;
    if (!recordId) throw new Error('No record ID was found in the current URL.');
    return recordId;
  }
  if (action.kind === 'copy-page-context') {
    return JSON.stringify(getNetSuiteUrlContext(url, root), null, 2);
  }
  throw new Error(`Unsupported direct action: ${action.id}`);
}

async function runToolbarAction(
  action: QuickActionDefinition,
  context: FeatureContext,
  dependencies: ContextualActionsToolbarDependencies,
): Promise<void> {
  if (action.kind === 'copy-current-url' || action.kind === 'copy-menu-path' || action.kind === 'copy-record-id' || action.kind === 'copy-page-context') {
    await writeClipboard(getDirectActionPayload(action, context), dependencies);
    return;
  }
  if (action.kind === 'open-record-xml') {
    openUrl(getRecordXmlUrl(context.url || getContextDocument(context).location.href), dependencies);
    return;
  }
  if (action.kind === 'open-url') {
    const root = getContextDocument(context);
    const quickActionContext = getQuickActionContext(context.url || root.location.href, root);
    const targetUrl = action.resolveUrl?.(quickActionContext);
    if (!targetUrl) throw new Error(`${action.label} is not available for this record.`);
    openUrl(targetUrl, dependencies, action.openTarget, action.openFeatures);
    return;
  }
  if (action.kind === 'edit-and-save-record') {
    const input = { ...context, panelInput: { nativeRecordAction: 'edit-and-save' } };
    const result = dependencies.runFeatureAction ? await dependencies.runFeatureAction('save-and-edit-button', input)
      : await launchFeature('save-and-edit-button', context.url, context.frame ?? { isTopFrame: true },
        { activateIfDisabled: true, confirmActivation: message => getDocumentWindow(getContextDocument(context)).confirm(message), panelInput: input.panelInput });
    if (!result.ok) throw new Error(result.error || 'Edit and Save could not be authorized.');
    return;
  }

  const featureId = action.featureId;
  if (!featureId) throw new Error(`No feature is attached to ${action.label}.`);
  const feature = contentFeatureRegistry.find((candidate) => candidate.id === featureId);
  if (!feature) throw new Error(`Unknown feature: ${featureId}.`);
  const result = dependencies.runFeatureAction
    ? await dependencies.runFeatureAction(featureId, context)
    : await launchFeature(
        featureId,
        context.url || getContextDocument(context).location.href,
        context.frame ?? { isTopFrame: true },
        {
          activateIfDisabled: featureId !== 'transaction-journey-map',
          confirmActivation: (message) => getDocumentWindow(getContextDocument(context)).confirm(message),
        },
      );
  if (!result.ok) throw new Error(result.error || `Could not open ${action.label}.`);
}

function closePopover(host: HTMLElement): void {
  disposeDensityControl?.();
  disposeDensityControl = undefined;
  clearHoverTimers();
  clearActionCloseTimer(host.ownerDocument);
  const trigger = toolbarTrigger(host);
  popoverLease?.release();
  popoverLease = undefined;
  popoverOpenSource = undefined;
  lastHoverOpenTime = 0;
  trigger?.setAttribute('aria-expanded', 'false');
}

function activePopover(): HTMLElement | undefined {
  return popoverLease?.host.querySelector<HTMLElement>('.nsp-qat-popover') ?? undefined;
}

function positionPopover(trigger: HTMLElement, popover: HTMLElement, host?: HTMLElement): void {
  const rootWindow = getDocumentWindow(trigger.ownerDocument);
  const isClassic = popover.dataset.nspUiMode === 'classic';
  const anchor = isClassic ? (host?.closest('td') || host || trigger) : trigger;
  const rawAnchorRect = anchor.getBoundingClientRect();
  const triggerRect = trigger.getBoundingClientRect();
  const anchorRect = (rawAnchorRect.width === 0 && rawAnchorRect.height === 0 && (triggerRect.width > 0 || triggerRect.height > 0))
    ? triggerRect
    : rawAnchorRect;
  const viewportPadding = 8;
  const offset = isClassic ? 0 : 2;
  const popoverRect = popover.getBoundingClientRect();

  const roomBelow = rootWindow.innerHeight - anchorRect.bottom - viewportPadding;
  const roomAbove = anchorRect.top - viewportPadding;
  const roomRight = rootWindow.innerWidth - anchorRect.right - viewportPadding;
  const roomLeft = anchorRect.left - viewportPadding;

  // In very short popup windows where both above and below are extremely constrained,
  // place beside if horizontal space allows.
  if (roomBelow < 180 && roomAbove < 180 && (roomRight >= 240 || roomLeft >= 240)) {
    const placeRight = roomRight >= 240 || roomRight >= roomLeft;
    const left = placeRight
      ? anchorRect.right + 4
      : Math.max(viewportPadding, anchorRect.left - popoverRect.width - 4);
    const top = Math.max(viewportPadding, Math.min(anchorRect.top, rootWindow.innerHeight - popoverRect.height - viewportPadding));
    popover.style.maxHeight = `${Math.max(160, Math.floor(rootWindow.innerHeight - 2 * viewportPadding))}px`;
    popover.style.overflowY = 'auto';
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
    popover.dataset.nspPlacement = placeRight ? 'right' : 'left';
    return;
  }

  const placeAbove = roomBelow < Math.min(240, popoverRect.height) && roomAbove > roomBelow;
  let top: number;

  if (placeAbove) {
    const maxAvailable = Math.max(140, Math.floor(roomAbove - offset));
    popover.style.maxHeight = `${maxAvailable}px`;
    popover.style.overflowY = 'auto';
    const effectiveHeight = Math.min(popoverRect.height || maxAvailable, maxAvailable);
    top = Math.max(viewportPadding, anchorRect.top - effectiveHeight - offset);
  } else {
    const maxAvailable = Math.max(140, Math.floor(roomBelow - offset));
    popover.style.maxHeight = `${maxAvailable}px`;
    popover.style.overflowY = 'auto';
    top = anchorRect.bottom + offset;
  }

  const left = Math.min(
    Math.max(viewportPadding, triggerRect.left),
    Math.max(viewportPadding, rootWindow.innerWidth - popoverRect.width - viewportPadding),
  );

  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
  popover.dataset.nspPlacement = placeAbove ? 'above' : 'below';
}

function scheduleHoverOpen(
  host: HTMLElement,
  context: FeatureContext,
  dependencies: ContextualActionsToolbarDependencies,
): void {
  if (!supportsFineHover(host.ownerDocument)) return;
  clearHoverCloseTimer();
  if (toolbarTrigger(host)?.getAttribute('aria-expanded') === 'true') return;
  if (hoverOpenTimer !== undefined) return;
  hoverOpenTimer = getDocumentWindow(host.ownerDocument).setTimeout(() => {
    hoverOpenTimer = undefined;
    if (!host.isConnected) return;
    renderPopover(host, context, dependencies, 'hover');
  }, HOVER_OPEN_DELAY_MS);
}

function scheduleHoverClose(host: HTMLElement): void {
  if (!supportsFineHover(host.ownerDocument)) return;
  clearHoverOpenTimer();
  clearHoverCloseTimer();
  if (popoverOpenSource === 'click') return;
  hoverCloseTimer = getDocumentWindow(host.ownerDocument).setTimeout(() => {
    hoverCloseTimer = undefined;
    if (!host.isConnected) return;
    closePopover(host);
  }, HOVER_CLOSE_DELAY_MS);
}

function createActionIcon(iconKey: QuickActionDefinition['iconKey'], root: Document): SVGSVGElement {
  const svg = createSvgIcon(root, iconKey, { size: 16 });
  svg.classList.add('nsp-qat-icon');
  return svg;
}

const SECTION_ORDER: readonly QuickActionSection[] = ['view-data', 'more-actions', 'tools', 'dashboard', 'navigation'];
const SECTION_LABELS: Record<QuickActionSection, string> = {
  dashboard: 'Dashboard',
  'more-actions': 'More Actions',
  navigation: 'Navigation',
  tools: 'Tools',
  'view-data': 'View Data',
};

function environmentBadgeLabel(environment: string | undefined): string {
  const value = (environment ?? '').toLowerCase();
  if (value === 'production') return 'PROD';
  if (value === 'release-preview') return 'RP';
  if (value === 'test-drive') return 'TSTDRV';
  const sandbox = /(?:sandbox|sb)(?:\s*#?\s*)?(\d+)/i.exec(value);
  return sandbox ? `SB${sandbox[1]}` : 'ENV?';
}

export function getRaccoDeckEnvironmentBadge(environment: string | undefined): { label: string; palette: ReturnType<typeof getEnvironmentBadgePalette> } {
  const kind = getEnvironmentBadgeKind(environment);
  return { label: environmentBadgeLabel(environment), palette: getEnvironmentBadgePalette(kind) };
}

async function countDependentRecords(url: string): Promise<number | undefined> {
  if (typeof fetch !== 'function') return undefined;
  const root = activeDocument ?? document;
  const quickActionContext = getQuickActionContext(url, root);
  const targetUrl = quickActionContext.recordId && quickActionContext.rectype
    ? new URL(
        `/core/pages/childrecords.nl?id=${encodeURIComponent(quickActionContext.recordId)}&t=CustomRecordEntry&rectype=${encodeURIComponent(quickActionContext.rectype)}`,
        quickActionContext.url,
      ).toString()
    : undefined;
  if (!targetUrl) return undefined;
  try {
    const response = await fetch(targetUrl, { credentials: 'include' });
    if (!response.ok) return undefined;
    const html = await response.text();
    const Parser = (getDocumentWindow(root) as Window & typeof globalThis).DOMParser;
    const parsed = new Parser().parseFromString(html, 'text/html');
    return parsed.querySelectorAll('.uir-list-body tbody tr:not(.uir-nodata-row) a:not([href="#"])').length;
  } catch {
    return undefined;
  }
}

async function runToolbarSubAction(
  parentAction: QuickActionDefinition,
  subAction: QuickSubActionDefinition,
  context: FeatureContext,
  dependencies: ContextualActionsToolbarDependencies,
): Promise<string> {
  const root = getContextDocument(context);
  const target = resolveFeatureContentTarget(
    context,
    root,
    isSupportedSearchResultPath,
  );
  const targetRoot = target.contentDocument;
  const targetUrl = target.expectedUrl;

  if (parentAction.id === 'search-result-exporter') {
    const downloadFn = dependencies.executeDownload ?? executeSavedSearchResultDownload;
    const copyFn = dependencies.executeCopy ?? executeSavedSearchResultCopy;

    if (subAction.id === 'export-xlsx') {
      const result = downloadFn('xlsx', targetUrl, targetRoot);
      return `Exported ${result.rowCount} rows to Excel (${result.filename}).`;
    }
    if (subAction.id === 'export-csv') {
      const result = downloadFn('csv', targetUrl, targetRoot);
      return `Exported ${result.rowCount} rows to CSV (${result.filename}).`;
    }
    if (subAction.id === 'export-json') {
      const result = downloadFn('json', targetUrl, targetRoot);
      return `Exported ${result.rowCount} rows to JSON (${result.filename}).`;
    }
    if (subAction.id === 'copy-csv') {
      const result = copyFn('csv', targetUrl, targetRoot);
      await writeClipboard(result.text, dependencies);
      return `Copied ${result.rowCount} rows as CSV to clipboard.`;
    }
    if (subAction.id === 'copy-json') {
      const result = copyFn('json', targetUrl, targetRoot);
      await writeClipboard(result.text, dependencies);
      return `Copied ${result.rowCount} rows as JSON to clipboard.`;
    }
  }

  throw new Error(`Unsupported sub-action: ${subAction.id}`);
}

function appendCollapsibleActionGroup(
  host: HTMLElement,
  sectionHost: HTMLElement,
  action: QuickActionDefinition,
  context: FeatureContext,
  dependencies: ContextualActionsToolbarDependencies,
  getBusyActionId: () => string | undefined,
  setBusyActionId: (id: string | undefined) => void,
  status: HTMLElement,
): void {
  const root = host.ownerDocument;
  const group = root.createElement('div');
  group.className = 'nsp-qat-action-group';
  group.dataset.nspQuickActionGroup = action.id;

  const row = root.createElement('div');
  row.className = 'nsp-qat-action-row';

  const mainButton = root.createElement('button');
  mainButton.type = 'button';
  mainButton.className = 'nsp-qat-action nsp-qat-action-main';
  mainButton.dataset.nspQuickAction = action.id;
  mainButton.setAttribute('role', 'menuitem');
  mainButton.title = action.description;

  mainButton.append(createActionIcon(action.iconKey, root));

  const label = root.createElement('span');
  label.className = 'nsp-qat-action-label';
  label.textContent = action.label;
  mainButton.append(label);

  const toggleButton = root.createElement('button');
  toggleButton.type = 'button';
  toggleButton.className = 'nsp-qat-collapsible-toggle';
  toggleButton.dataset.nspCollapsibleToggle = action.id;
  toggleButton.setAttribute('aria-expanded', 'false');
  toggleButton.setAttribute('aria-haspopup', 'menu');
  toggleButton.title = `Toggle ${action.label} options`;

  const chevronSvg = createSvgIcon(root, 'chevron-down', { size: 14 });
  chevronSvg.classList.add('nsp-qat-chevron');
  toggleButton.append(chevronSvg);

  row.append(mainButton, toggleButton);
  group.append(row);

  const subactionsContainer = root.createElement('div');
  subactionsContainer.className = 'nsp-qat-subactions';
  subactionsContainer.setAttribute('role', 'menu');
  subactionsContainer.setAttribute('aria-label', `${action.label} options`);

  let isExpanded = false;
  let expandTimer: number | undefined;
  let collapseTimer: number | undefined;

  const setExpanded = (expanded: boolean) => {
    isExpanded = expanded;
    toggleButton.setAttribute('aria-expanded', String(expanded));
    if (expanded) {
      group.classList.add('is-expanded');
    } else {
      group.classList.remove('is-expanded');
    }
  };

  const scheduleExpand = () => {
    if (collapseTimer !== undefined) {
      getDocumentWindow(root).clearTimeout(collapseTimer);
      collapseTimer = undefined;
    }
    if (isExpanded || expandTimer !== undefined) return;
    expandTimer = getDocumentWindow(root).setTimeout(() => {
      expandTimer = undefined;
      setExpanded(true);
    }, 120);
  };

  const scheduleCollapse = () => {
    if (expandTimer !== undefined) {
      getDocumentWindow(root).clearTimeout(expandTimer);
      expandTimer = undefined;
    }
    if (!isExpanded || collapseTimer !== undefined) return;
    collapseTimer = getDocumentWindow(root).setTimeout(() => {
      collapseTimer = undefined;
      setExpanded(false);
    }, 200);
  };

  group.addEventListener('pointerenter', scheduleExpand);
  group.addEventListener('pointerleave', scheduleCollapse);

  toggleButton.addEventListener('click', (event) => {
    event.stopPropagation();
    if (expandTimer !== undefined) {
      getDocumentWindow(root).clearTimeout(expandTimer);
      expandTimer = undefined;
    }
    if (collapseTimer !== undefined) {
      getDocumentWindow(root).clearTimeout(collapseTimer);
      collapseTimer = undefined;
    }
    setExpanded(!isExpanded);
  });

  mainButton.addEventListener('click', async () => {
    if (getBusyActionId()) return;
    setBusyActionId(action.id);
    mainButton.disabled = true;
    mainButton.setAttribute('aria-busy', 'true');
    status.dataset.tone = 'neutral';
    status.textContent = `Opening ${action.label}...`;
    try {
      await runToolbarAction(action, context, dependencies);
      status.dataset.tone = 'success';
      status.textContent = `${action.label} opened.`;
    } catch (error) {
      status.dataset.tone = 'error';
      status.textContent = error instanceof Error ? error.message : `Could not run ${action.label}.`;
    } finally {
      setBusyActionId(undefined);
      mainButton.disabled = false;
      mainButton.removeAttribute('aria-busy');
    }
  });

  for (const subAction of action.subActions ?? []) {
    const subButton = root.createElement('button');
    subButton.type = 'button';
    subButton.className = 'nsp-qat-subaction';
    subButton.dataset.nspQuickSubaction = subAction.id;
    subButton.setAttribute('role', 'menuitem');
    if (subAction.description) subButton.title = subAction.description;

    if (subAction.iconKey) {
      subButton.append(createActionIcon(subAction.iconKey, root));
    }

    const subLabel = root.createElement('span');
    subLabel.className = 'nsp-qat-subaction-label';
    subLabel.textContent = subAction.label;
    subButton.append(subLabel);

    subButton.addEventListener('click', async (event) => {
      event.stopPropagation();
      if (getBusyActionId()) return;
      setBusyActionId(subAction.id);
      subButton.disabled = true;
      subButton.setAttribute('aria-busy', 'true');
      status.dataset.tone = 'neutral';
      status.textContent = `Executing ${subAction.label}...`;
      try {
        const resultMessage = await runToolbarSubAction(action, subAction, context, dependencies);
        status.dataset.tone = 'success';
        status.textContent = resultMessage;
        clearActionCloseTimer(root);
        const completedPopover = activePopover();
        actionCloseTimer = getDocumentWindow(root).setTimeout(() => {
          actionCloseTimer = undefined;
          if (!host.isConnected || activePopover() !== completedPopover) return;
          closePopover(host);
        }, 1_200);
      } catch (error) {
        status.dataset.tone = 'error';
        status.textContent = error instanceof Error ? error.message : `Could not execute ${subAction.label}.`;
      } finally {
        setBusyActionId(undefined);
        subButton.disabled = false;
        subButton.removeAttribute('aria-busy');
      }
    });

    subactionsContainer.append(subButton);
  }

  group.append(subactionsContainer);
  sectionHost.append(group);
}

function appendActionButton(
  host: HTMLElement,
  sectionHost: HTMLElement,
  action: QuickActionDefinition,
  context: FeatureContext,
  dependencies: ContextualActionsToolbarDependencies,
  getBusyActionId: () => string | undefined,
  setBusyActionId: (id: string | undefined) => void,
  status: HTMLElement,
): void {
  if (action.subActions && action.subActions.length > 0) {
    appendCollapsibleActionGroup(
      host,
      sectionHost,
      action,
      context,
      dependencies,
      getBusyActionId,
      setBusyActionId,
      status,
    );
    return;
  }

  const root = host.ownerDocument;
  const button = root.createElement('button');
  button.type = 'button';
  button.className = action.kind === 'open-command-center' ? 'nsp-qat-action nsp-qat-action-footer' : 'nsp-qat-action';
  button.dataset.nspQuickAction = action.id;
  button.setAttribute('role', 'menuitem');
  button.title = action.description;

  button.append(createActionIcon(action.iconKey, root));

  const label = root.createElement('span');
  label.className = 'nsp-qat-action-label';
  label.textContent = action.label;
  button.append(label);

  if (action.id === 'custom-record-dependent-records') {
    void countDependentRecords(context.url || getContextDocument(context).location.href).then((count) => {
      if (count === undefined || !button.isConnected) return;
      label.textContent = `View Dependent Records (${count})`;
    });
  }

  button.addEventListener('click', async () => {
    if (getBusyActionId()) return;
    setBusyActionId(action.id);
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    status.dataset.tone = 'neutral';
    status.textContent = `Opening ${action.label}...`;
    try {
      await runToolbarAction(action, context, dependencies);
      status.dataset.tone = 'success';
      status.textContent =
        action.kind === 'copy-current-url' || action.kind === 'copy-menu-path' || action.kind === 'copy-record-id' || action.kind === 'copy-page-context'
          ? `${action.label} copied.`
          : action.kind === 'edit-and-save-record'
          ? t('recordEditSaveBackendSaved', 'Record saved through the API. Client Scripts were not run.')
          : `${action.label} opened.`;
      if (action.kind === 'copy-current-url' || action.kind === 'copy-menu-path' || action.kind === 'copy-record-id' || action.kind === 'copy-page-context') {
        clearActionCloseTimer(root);
        const completedPopover = activePopover();
        actionCloseTimer = getDocumentWindow(root).setTimeout(() => {
          actionCloseTimer = undefined;
          if (!host.isConnected || activePopover() !== completedPopover) return;
          closePopover(host);
        }, 1_200);
      }
    } catch (error) {
      status.dataset.tone = 'error';
      status.textContent = error instanceof Error ? error.message : `Could not run ${action.label}.`;
      const view = root.defaultView;
      if (action.featureId === 'transaction-journey-map' && error instanceof Error && isJourneyFormUnavailable(error.message)
        && view && context.url === view.location.href && getJourneyNextTarget(context.url)) {
        const url = getJourneyStandardViewUrl(view);
        if (url && status.isConnected) {
          const link = root.createElement('a');
          link.textContent = getJourneyNextTarget(context.url)?.recordType === 'invoice'
            ? t('quickActionJourneyStandardInvoice', 'Open invoice in standard view')
            : t('quickActionJourneyStandardTransaction', 'Open transaction in standard view');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.addEventListener('click', event => {
            if (context.url !== view.location.href || getJourneyStandardViewUrl(view) !== url) {
              event.preventDefault();
              link.remove();
            }
          });
          status.append(' ', link);
        }
      }
    } finally {
      setBusyActionId(undefined);
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });

  sectionHost.append(button);
}

function renderPopover(
  host: HTMLElement,
  context: FeatureContext,
  dependencies: ContextualActionsToolbarDependencies,
  source: 'hover' | 'click' = 'click',
): void {
  closePopover(host);
  popoverOpenSource = source;
  lastHoverOpenTime = source === 'hover' ? Date.now() : 0;

  const root = host.ownerDocument;
  let busyActionId: string | undefined;
  const popover = root.createElement('div');
  popover.className = 'nsp-qat-popover';
  popover.setAttribute('role', 'menu');
  popover.dataset.nspUiMode = host.dataset.nspUiMode ?? 'next';
  popover.style.position = 'fixed';
  popover.style.boxSizing = 'border-box';
  const popoverRoot = popover.attachShadow({ mode: 'open' });
  appendContextualActionsToolbarStyle(popoverRoot);
  const content = root.createElement('div');
  content.className = 'nsp-qat-popover';
  content.dataset.nspUiMode = host.dataset.nspUiMode ?? 'next';

  const pageContext = getNetSuiteUrlContext(context.url || root.location.href, context.uiAdapter?.hostDocument ?? root);
  const shellMode = isNextHeaderContext(context) ? 'next' : pageContext.uiMode;
  const contextHeader = root.createElement('button');
  contextHeader.type = 'button';
  contextHeader.className = 'nsp-qat-context-header';
  contextHeader.setAttribute('role', 'menuitem');
  contextHeader.textContent = `${pageContext.accountId ?? 'Account?'} · ${environmentBadgeLabel(pageContext.environment)} · ${shellMode}`;
  contextHeader.title = 'Open Environment Context and Page Diagnostics';
  contextHeader.addEventListener('click', async () => {
    try {
      const result = await launchFeature('environment-context-banner', context.url || root.location.href, context.frame ?? { isTopFrame: true }, { activateIfDisabled: true });
      if (!result.ok) throw new Error(result.error || 'Could not open Environment Context.');
      closePopover(host);
    } catch (error) { status.textContent = error instanceof Error ? error.message : 'Could not open Environment Context.'; status.dataset.tone = 'error'; }
  });
  content.append(contextHeader);

  if (resolveNextDensityTarget(context)) {
    const density = createNextCompactDensityControl(root, context, 'toolbar');
    disposeDensityControl = density.dispose;
    content.append(density.host);
  }

  const status = root.createElement('div');
  status.className = 'nsp-qat-status';
  status.setAttribute('aria-live', 'polite');
  status.textContent = '';

  const actions = getActionsForContext(context, dependencies);
  for (const section of SECTION_ORDER) {
    const sectionActions = actions.filter((action) => action.section === section);
    if (!sectionActions.length) continue;
    const sectionHost = root.createElement('div');
    sectionHost.className = 'nsp-qat-section';
    sectionHost.dataset.nspQatSection = section;

    const heading = root.createElement('div');
    heading.className = 'nsp-qat-section-heading';
    heading.textContent = SECTION_LABELS[section];
    sectionHost.append(heading);

    for (const action of sectionActions) {
      appendActionButton(
        host,
        sectionHost,
        action,
        context,
        dependencies,
        () => busyActionId,
        (id) => {
          busyActionId = id;
        },
        status,
      );
    }

    content.append(sectionHost);
  }

  content.append(status);
  popoverRoot.append(content);
  const lease = claimOverlay({
    document: root,
    owner: 'contextual-actions-toolbar',
    slot: 'menu',
    layer: OVERLAY_LAYER.modal,
    lane: OVERLAY_LANE.free,
  });
  popoverLease = lease;
  lease.host.append(popover);
  const trigger = toolbarTrigger(host);
  if (trigger) {
    trigger.setAttribute('aria-expanded', 'true');
    positionPopover(trigger, popover, host);
  }
  popover.addEventListener('pointerenter', clearHoverCloseTimer);
  popover.addEventListener('pointerleave', () => scheduleHoverClose(host));
}

function createHost(
  context: FeatureContext,
  dependencies: ContextualActionsToolbarDependencies,
  target: ToolbarInsertionTarget,
): HTMLElement {
  const root = target.element.ownerDocument;
  const adapter = context.uiAdapter ?? resolveNetSuiteUiAdapter(root);
  const isHostElement = Boolean(adapter.hostDocument && root === adapter.hostDocument);
  const uiMode = isNextCustomerTransactionShell(context) ? 'next' : isHostElement
    ? adapter.mode
    : (adapter.mode === 'next' && adapter.contentDocument !== adapter.hostDocument && adapter.contentMode === 'unknown'
        ? 'classic'
        : adapter.contentMode);
  // In NetSuite Classic table button bars (<tr><td>...</td></tr>), participate as a <td> cell
  // with NetSuite's exact button-menu structure: <td class="uir-button-menu" data-automation-id="button-menu-nspowertoysmenu"><ul class="ns-menu"><li class="ns-menuitem"><a role="button" class="nsp-qat-trigger">...</a></li></ul></td>
  // In all other layouts, use an inline-flex <span> with a <button>.
  const isTableCellTarget =
    (target.mode === 'after' && Boolean(target.element.closest('tr') || target.element.tagName === 'TD')) ||
    (target.mode === 'append' && target.element.tagName === 'TR');
  const hostTagName = isTableCellTarget ? 'td' : 'span';
  const host = root.createElement(hostTagName);
  host.id = HOST_ID;
  host.dataset.nspFeature = 'contextual-actions-toolbar';
  host.dataset.nspUiMode = uiMode;
  host.className = 'nsp-qat-host';
  // HTML table cells cannot host a ShadowRoot in Chromium. Keep the <td> as
  // the minimal NetSuite structural bridge and isolate the owned UI in a span.
  const surfaceHost = isTableCellTarget ? root.createElement('span') : host;
  surfaceHost.dataset.nspUiMode = uiMode;
  surfaceHost.setAttribute('data-nsp-shadow-surface', 'contextual-actions-toolbar');
  const shadowRoot = surfaceHost.attachShadow({ mode: 'open' });
  appendContextualActionsToolbarStyle(shadowRoot);
  if (uiMode === 'classic') {
    host.classList.add('nsp-qat-classic-item');
    if (isTableCellTarget) {
      host.classList.add('uir-button-menu');
      host.setAttribute('data-automation-id', 'button-menu-nspowertoysmenu');
    }
  } else if (uiMode === 'redwood') {
    host.classList.add('nsp-qat-redwood-item');
    if (isTableCellTarget) {
      host.classList.add('uir-button-menu');
    }
  } else if (uiMode === 'next') {
    host.classList.add('nsp-qat-next-item');
  }

  const trigger = root.createElement(isTableCellTarget ? 'a' : 'button');
  if (trigger.tagName === 'BUTTON') {
    trigger.type = 'button';
  } else {
    trigger.setAttribute('href', 'javascript:void(0)');
    trigger.setAttribute('role', 'button');
  }
  trigger.className = 'nsp-qat-trigger';
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.textContent = 'RaccoDeck';
  const contextLabel = getNetSuiteUrlContext(context.url || root.location.href, getContextDocument(context));
  const badge = getRaccoDeckEnvironmentBadge(contextLabel.environment);
  const environmentBadge = root.createElement('span');
  environmentBadge.className = 'nsp-qat-environment-badge';
  environmentBadge.setAttribute('aria-label', `${contextLabel.accountId ?? 'Unknown account'} · ${badge.label}`);
  environmentBadge.setAttribute('role', 'img');
  environmentBadge.style.setProperty('--nsp-qat-environment-background', badge.palette.background);
  environmentBadge.style.setProperty('--nsp-qat-environment-border', badge.palette.border);
  environmentBadge.title = `${contextLabel.accountId ?? 'Unknown account'} · ${badge.label}`;
  trigger.append(environmentBadge);
  const chevron = root.createElement('span');
  chevron.className = 'nsp-qat-trigger-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  trigger.append(chevron);
  trigger.addEventListener('click', (event) => {
    event.preventDefault();
    clearHoverTimers();
    const isOpen = trigger.getAttribute('aria-expanded') === 'true';
    if (isOpen) {
      if (popoverOpenSource === 'hover' || (lastHoverOpenTime > 0 && Date.now() - lastHoverOpenTime < 800)) {
        popoverOpenSource = 'click';
        lastHoverOpenTime = 0;
        return;
      }
      closePopover(host);
      return;
    }
    renderPopover(host, context, dependencies, 'click');
  });
  const openOnHover = () => scheduleHoverOpen(host, context, dependencies);
  trigger.addEventListener('pointerenter', openOnHover);
  trigger.addEventListener('keydown', (event) => {
    const key = (event as KeyboardEvent).key;
    if (key === 'ArrowDown' || key === 'Enter' || key === ' ') {
      if (trigger.getAttribute('aria-expanded') !== 'true') {
        event.preventDefault();
        renderPopover(host, context, dependencies, 'click');
      }
    }
  });
  host.addEventListener('pointerenter', openOnHover);
  host.addEventListener('pointerleave', () => scheduleHoverClose(host));

  if (isTableCellTarget) {
    const ul = root.createElement('ul');
    ul.className = 'ns-menu';
    const li = root.createElement('li');
    li.className = 'ns-menuitem';
    li.append(trigger);
    ul.append(li);
    shadowRoot.append(ul);
    host.append(surfaceHost);
  } else {
    shadowRoot.append(trigger);
  }

  return host;
}

function attachGlobalListeners(root: Document): void {
  const rootWindow = getDocumentWindow(root);
  if (!documentPointerListener) {
    documentPointerListener = (event) => {
      const host = root.getElementById(HOST_ID);
      if (!host) return;
      const popover = activePopover();
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      if (
        path.includes(host)
        || (popover && path.includes(popover))
        || (event.target instanceof Node && (host.contains(event.target) || popover?.contains(event.target)))
      ) {
        return;
      }
      closePopover(host);
    };
    root.addEventListener('pointerdown', documentPointerListener, true);
  }
  if (!documentKeyListener) {
    documentKeyListener = (event) => {
      if (event.key !== 'Escape') return;
      const host = root.getElementById(HOST_ID);
      if (host) closePopover(host);
    };
    root.addEventListener('keydown', documentKeyListener, true);
  }
  if (!documentViewportListener) {
    documentViewportListener = (event) => {
      if (event.type === 'resize' && (isNextHeaderContext(activeContext) || isNextCustomerTransactionShell(activeContext))) scheduleRemount();
      const host = root.getElementById(HOST_ID);
      const trigger = host ? toolbarTrigger(host) : null;
      const popover = activePopover();
      if (trigger && popover) positionPopover(trigger, popover, host ?? undefined);
    };
    rootWindow.addEventListener('resize', documentViewportListener);
    rootWindow.addEventListener('scroll', documentViewportListener, true);
  }
}

function detachGlobalListeners(root: Document = activeDocument ?? document): void {
  const rootWindow = getDocumentWindow(root);
  if (documentPointerListener) {
    root.removeEventListener('pointerdown', documentPointerListener, true);
    documentPointerListener = undefined;
  }
  if (documentKeyListener) {
    root.removeEventListener('keydown', documentKeyListener, true);
    documentKeyListener = undefined;
  }
  if (documentViewportListener) {
    rootWindow.removeEventListener('resize', documentViewportListener);
    rootWindow.removeEventListener('scroll', documentViewportListener, true);
    documentViewportListener = undefined;
  }
}

function scheduleRemount(): void {
  if (!activeContext || remountTimer !== undefined) return;
  const root = activeContext.uiAdapter?.hostDocument ?? activeDocument ?? getContextDocument(activeContext);
  remountTimer = getDocumentWindow(root).setTimeout(() => {
    remountTimer = undefined;
    if (activeContext) mountContextualActionsToolbar(activeContext, activeDependencies);
  }, 150);
}

const NEXT_RECORD_HEADER_ACTIONS = 'header[data-automation-id="header-title-wrapper"] [data-automation-id="header-actions"], header[data-testid="record-header"] [data-automation-id="header-actions"]';
const NEXT_NATIVE_HEADER_ACTIONS = 'body > header > [data-automation-id="header-actions"]';
const NEXT_TRANSACTION_ACTION_GROUPS = [NEXT_WIDE_ACTIONS, NEXT_COMPACT_ACTIONS, NEXT_RECORD_HEADER_ACTIONS, NEXT_NATIVE_HEADER_ACTIONS];
const NATIVE_ACTION = ':scope > :is(oj-c-button, oj-button, button, input[type="button"], input[type="submit"], a[role="button"])';

function isNextCustomerTransactionShell(context: FeatureContext | undefined): boolean {
  if (!context || context.frame?.isTopFrame === false) return false;
  if (getJourneyNextTarget(context.url)) return true;
  // Invoice also owns its header on existing create/edit routes.
  try { return getNextRecordRoute(new URL(context.url))?.slug === 'invoice'; }
  catch { return false; }
}

function isEmbeddedNextCustomerTransaction(context: FeatureContext): boolean {
  if (context.frame?.isTopFrame !== false) return false;
  if (getJourneyNativeTarget(context.url)) return true;
  try {
    const url = new URL(context.url);
    return url.pathname === '/app/accounting/transactions/custinvc.nl' && url.searchParams.get('classicIframe') === 'T';
  } catch { return false; }
}

function nextHeaderActionTarget(doc: Document | undefined, requiresRecordHeader = false): ToolbarInsertionTarget | undefined {
  if (!doc) return undefined;
  // Next may retain both rows while a responsive breakpoint hides one of them.
  for (const selector of requiresRecordHeader ? NEXT_TRANSACTION_ACTION_GROUPS : [NEXT_WIDE_ACTIONS, NEXT_COMPACT_ACTIONS]) {
    const groups = doc.querySelectorAll<HTMLElement>(selector);
    if (selector === NEXT_NATIVE_HEADER_ACTIONS && (groups.length !== 1 || doc.querySelector('iframe#classicIframe') ||
      !doc.querySelector(':is(main,[role="main"]) > :is(oj-form-layout,oj-table)'))) continue;
    for (const group of groups) {
      const neighbour = group.querySelector<HTMLElement>(requiresRecordHeader ? NATIVE_ACTION : ':scope > oj-c-button');
      if (requiresRecordHeader && !neighbour) continue;
      if (group.closest('[hidden], [aria-hidden="true"], [inert], [data-nsp-overlay-portal], [data-nsp-injected], [data-nsp-shadow-surface]')) continue;
      let visible = true;
      for (let element: HTMLElement | null = group; element; element = element.parentElement) {
        const style = doc.defaultView?.getComputedStyle(element);
        if (style?.display === 'none' || style?.visibility === 'hidden') {
          visible = false;
          break;
        }
        if (!requiresRecordHeader && element.matches('.ns-ui-toolkit-header__actions')) break;
      }
      if (!visible) continue;
      // The unwrapped secondary group stacks its own button and menu vertically.
      // Insert beside the entire group to keep the toolbar on one line.
      if (requiresRecordHeader && group.matches(NEXT_COMPACT_ACTIONS)
        && group.querySelector(':scope > oj-menu') && !group.querySelector(':scope > .ns-ui-toolkit-header-actions__secondary-buttons')) {
        const toolbar = group.parentElement!;
        const next = group.nextElementSibling;
        const primary = next?.id === HOST_ID ? next.nextElementSibling : next;
        if (!primary?.matches('.ns-ui-toolkit-header-actions__primary') || !['flex', 'inline-flex'].includes(doc.defaultView?.getComputedStyle(toolbar).display ?? '')) continue;
        return { element: group, mode: 'after' };
      }
      return neighbour ? { element: neighbour, mode: 'after' } : { element: group, mode: 'append' };
    }
  }
  return undefined;
}

function scheduleRemountIfHostMissing(): void {
  const hostDoc = activeContext?.uiAdapter?.hostDocument ?? (typeof document !== 'undefined' ? document : undefined);
  const contentDoc = activeContext?.uiAdapter?.contentDocument ?? hostDoc;
  const host = hostDoc?.getElementById(HOST_ID) ?? contentDoc?.getElementById(HOST_ID);
  if (isNextCustomerTransactionShell(activeContext)) {
    if (host?.isConnected && !host.parentElement?.matches(NEXT_TRANSACTION_ACTION_GROUPS.join(','))
      && !(host.parentElement?.matches(NEXT_ACTION_TOOLBAR) && host.previousElementSibling?.matches(NEXT_COMPACT_ACTIONS))) {
      host.remove();
    }
    scheduleRemount();
    return;
  }
  if (host?.isConnected) {
    if (!isNextHeaderContext(activeContext)) return;
    // Mutation callbacks also run for ordinary record content. Keep visibility
    // reads in the debounced mount when a suitable action group has appeared.
    if (host.parentElement?.matches(NEXT_WIDE_ACTIONS)) return;
    if (!hostDoc?.querySelector(NEXT_WIDE_ACTIONS)
      && (host.parentElement?.matches(NEXT_COMPACT_ACTIONS) || !hostDoc?.querySelector(NEXT_COMPACT_ACTIONS))) return;
  }
  scheduleRemount();
}

function isNextHeaderContext(context?: FeatureContext): boolean {
  return Boolean(context?.frame?.isTopFrame && /^https?:\/\/[^/?#]+\/next\//i.test(context.url));
}

function observeFrame(frame: HTMLIFrameElement | null): void {
  if (frame === observedFrame) return;
  observedFrame?.removeEventListener('load', scheduleRemount);
  observedFrame = frame ?? undefined;
  observedFrame?.addEventListener('load', scheduleRemount);
}

function clearMountRetry(): void {
  if (mountRetryTimer !== undefined) {
    getDocumentWindow(activeDocument ?? document).clearTimeout(mountRetryTimer);
    mountRetryTimer = undefined;
  }
  mountRetriesRemaining = 0;
}

function scheduleMountRetry(context: FeatureContext, dependencies: ContextualActionsToolbarDependencies): void {
  if (mountRetryTimer !== undefined || mountRetriesRemaining <= 0) return;

  const retryDoc = context.uiAdapter?.hostDocument ?? (typeof document !== 'undefined' ? document : undefined)!;
  mountRetryTimer = getDocumentWindow(retryDoc).setTimeout(() => {
    mountRetryTimer = undefined;
    mountRetriesRemaining -= 1;
    if (activeContext !== context) return;

    mountContextualActionsToolbar(context, dependencies);
  }, MOUNT_RETRY_DELAY_MS);
}

export function resolveToolbarDocumentAndTarget(
  context: FeatureContext,
): { target: ToolbarInsertionTarget; targetDocument: Document } | undefined {
  const hostDoc = context.uiAdapter?.hostDocument ?? (typeof document !== 'undefined' ? document : undefined);
  const contentDoc = context.uiAdapter?.contentDocument ?? hostDoc;

  // 1. Prefer button-anchored targets in hostDoc (e.g. Next native header with buttons)
  if (hostDoc) {
    const hostTarget = findToolbarInsertionTarget(hostDoc);
    if (hostTarget && hostTarget.mode === 'after') {
      return { target: hostTarget, targetDocument: hostTarget.element.ownerDocument ?? hostDoc };
    }
  }

  // 2. Prefer button-anchored targets in contentDoc (e.g. classicIframe with native buttons)
  if (contentDoc && contentDoc !== hostDoc) {
    const contentTarget = findToolbarInsertionTarget(contentDoc);
    if (contentTarget && contentTarget.mode === 'after') {
      return { target: contentTarget, targetDocument: contentTarget.element.ownerDocument ?? contentDoc };
    }
  }

  // 3. Fallback: container / title targets in hostDoc
  if (hostDoc) {
    const hostTarget = findToolbarInsertionTarget(hostDoc);
    if (hostTarget) {
      return { target: hostTarget, targetDocument: hostTarget.element.ownerDocument ?? hostDoc };
    }
  }

  // 4. Fallback: container / title targets in contentDoc
  if (contentDoc && contentDoc !== hostDoc) {
    const contentTarget = findToolbarInsertionTarget(contentDoc);
    if (contentTarget) {
      return { target: contentTarget, targetDocument: contentTarget.element.ownerDocument ?? contentDoc };
    }
  }

  return undefined;
}

export function mountContextualActionsToolbar(
  context: FeatureContext,
  dependencies: ContextualActionsToolbarDependencies = {},
): HTMLElement | undefined {
  if (isEmbeddedNextCustomerTransaction(context)) {
    cleanupContextualActionsToolbar();
    return undefined;
  }
  const hostDoc = context.uiAdapter?.hostDocument ?? (typeof document !== 'undefined' ? document : undefined);
  const contentDoc = context.uiAdapter?.contentDocument ?? hostDoc;
  if (activeContext && activeContext.url !== context.url) cleanupContextualActionsToolbar();
  activeContext = context;
  activeDependencies = dependencies;

  observeFrame(hostDoc?.querySelector<HTMLIFrameElement>('iframe#classicIframe') ?? null);
  const requiresRecordHeader = isNextCustomerTransactionShell(context);
  const nextTarget = requiresRecordHeader || isNextHeaderContext(context) ? nextHeaderActionTarget(hostDoc, requiresRecordHeader) : undefined;
  const existing = hostDoc?.getElementById(HOST_ID) ?? contentDoc?.getElementById(HOST_ID);
  if (existing?.isConnected && (nextTarget
    ? (nextTarget.mode === 'after' ? existing.previousElementSibling === nextTarget.element : existing.parentElement === nextTarget.element)
    : !requiresRecordHeader)) {
    clearMountRetry();
    return existing;
  }
  const resolved = nextTarget ? { targetDocument: nextTarget.element.ownerDocument, target: nextTarget }
    : requiresRecordHeader ? undefined : resolveToolbarDocumentAndTarget(context);
  if (!resolved && requiresRecordHeader && hostDoc) {
    if (activeDocument && (activeDocument !== hostDoc || activeDocument.getElementById(STYLE_ID))) {
      cleanupContextualActionsToolbar();
    }
    activeDocument = hostDoc;
    activeContext = context;
    activeDependencies = dependencies;
    attachGlobalListeners(hostDoc);
    unsubscribeMutations ??= (dependencies.subscribe ?? subscribeDomMutations)(
      OBSERVER_ID, scheduleRemountIfHostMissing, hostDoc.documentElement,
      { attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'] },
    );
    return undefined;
  }
  if (!resolved) {
    if (hostDoc && isNextHeaderContext(context)) {
      unsubscribeMutations ??= (dependencies.subscribe ?? subscribeDomMutations)(
        OBSERVER_ID, scheduleRemountIfHostMissing, hostDoc.documentElement,
      );
    }
    if (mountRetriesRemaining === 0) mountRetriesRemaining = MAX_MOUNT_RETRIES;
    scheduleMountRetry(context, dependencies);
    return undefined;
  }

  const { target, targetDocument: root } = resolved;
  if (activeDocument && (activeDocument !== root || existing)) cleanupContextualActionsToolbar();
  activeContext = context;
  activeDependencies = dependencies;
  activeDocument = root;
  observeFrame(hostDoc?.querySelector<HTMLIFrameElement>('iframe#classicIframe') ?? null);

  const currentUrl = context.url || root.location?.href || hostDoc?.location?.href || '';
  const recordContext = getNetSuiteRecordActionContext(currentUrl, root);
  const isNextRoute = Boolean(currentUrl.includes('/next/'));
  if (
    (!isNextRoute && recordContext.pageType === 'unknown') ||
    recordContext.isLoginLike ||
    recordContext.isScriptletLike ||
    isNetSuiteNoticePage(root)
  ) {
    cleanupContextualActionsToolbar();
    return undefined;
  }

  clearMountRetry();
  ensureContextualActionsToolbarStyle(root);
  let host: HTMLElement;
  try {
    host = createHost(context, dependencies, target);
    appendHostToTarget(host, target);
  } catch {
    // NetSuite can replace an action-bar node between detection and insertion.
    // Keep this transient structural race out of the content orchestrator and
    // retry against the next rendered bar instead.
    if (mountRetriesRemaining === 0) mountRetriesRemaining = MAX_MOUNT_RETRIES;
    scheduleMountRetry(context, dependencies);
    return undefined;
  }
  attachGlobalListeners(root);
  void refreshQuickActionRuntimeState();

  unsubscribeMutations ??= (dependencies.subscribe ?? subscribeDomMutations)(
    OBSERVER_ID,
    scheduleRemountIfHostMissing,
    (hostDoc ?? root).documentElement,
    requiresRecordHeader ? { attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'] } : undefined,
  );
  return host;
}

export function cleanupContextualActionsToolbar(): void {
  observeFrame(null);
  disposeDensityControl?.();
  disposeDensityControl = undefined;
  const root = activeDocument ?? document;
  clearHoverTimers();
  clearActionCloseTimer(root);
  clearMountRetry();
  if (remountTimer !== undefined) {
    getDocumentWindow(activeContext?.uiAdapter?.hostDocument ?? root).clearTimeout(remountTimer);
    remountTimer = undefined;
  }
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  detachGlobalListeners(root);
  popoverLease?.release();
  popoverLease = undefined;
  popoverOpenSource = undefined;
  lastHoverOpenTime = 0;
  root.getElementById(HOST_ID)?.remove();
  root.getElementById(STYLE_ID)?.remove();
  activeContext = undefined;
  activeDependencies = {};
  activeDocument = undefined;
}

const entry: FeatureEntry = {
  onEnable(context) {
    mountContextualActionsToolbar(context);
  },
  onDisable() {
    cleanupContextualActionsToolbar();
  },
  onPageLoad(context) {
    mountContextualActionsToolbar(context);
  },
};

export default entry;
