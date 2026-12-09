import { readFileSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MODULE_ROOT = resolve('src/modules');
const MAX_FINGERPRINT_LENGTH = 600;
const FIXED_PATTERNS = [
  /\bposition\s*:\s*fixed\b/gi,
  /\bposition\s*:\s*['"]fixed['"]/gi,
  /\.style\.position\s*=\s*['"]fixed['"]/gi,
  /\.style\.setProperty\(\s*['"]position['"]\s*,\s*['"]fixed['"]/gi,
] as const;
const MANAGER_API = /\b(?:claimOverlay|createShadowSurface|applyOverlayLayer|overlayLayerCss|overlayLayerStyle)\s*\(/;

interface FixedOccurrence {
  end: number;
  path: string;
  start: number;
  token: string;
}

interface SurfaceContract {
  fingerprint: string;
  id: string;
  mode: 'exception' | 'managed';
  note: string;
  path: string;
  proof?: string;
}

function lines(...values: string[]): string {
  return values.join('\n');
}

function managed(
  id: string,
  path: string,
  fingerprint: string,
  proof: string,
  note: string,
): SurfaceContract {
  return { fingerprint, id, mode: 'managed', note, path, proof };
}

function exception(
  id: string,
  path: string,
  fingerprint: string,
  note: string,
): SurfaceContract {
  return { fingerprint, id, mode: 'exception', note, path };
}

const SURFACES: readonly SurfaceContract[] = [
  managed(
    'help-center-search',
    'help-center-enhancer/help-center-search.ts',
    ':host { position: fixed; top: 18px; right: 24px; max-width: calc(100vw - 48px); font: 13px system-ui, sans-serif; }',
    "  try { surface = createShadowSurface({ document: doc, owner: 'help-center-search', slot: 'search', css: SEARCH_CSS, mode: 'closed' }); }",
    'The closed Shadow DOM search panel uses a managed surface and releases its overlay lease on cleanup.',
  ),
  exception(
    'advanced-field-help-floating-card',
    'advanced-field-help-panel/module.entry.ts',
    lines(
      "    'position: fixed',",
      "    'inset: 0',",
      "    'background: rgba(15, 28, 37, 0.4)',",
    ),
    'Full-screen floating overlay for Alt+Click inspection and code snippets; cleaned up via clearAdvancedFieldHelpCard.',
  ),
  managed(
    'advanced-pdf-autocomplete-menu',
    'advanced-pdf-template-documenter/advanced-pdf-power-tools.ts',
    lines(
      "      menu.style.position = 'fixed';",
      '      menu.style.left = `${Math.min(Math.max(edge, box.left), maxLeft)}px`;',
    ),
    lines(
      '      menuLease = claimOverlay({',
      '        document: root,',
      "        owner: 'advanced-pdf-template-documenter',",
      "        slot: 'autocomplete',",
    ),
    'The viewport-anchored suggestions menu remains mounted in and cleaned up by its dedicated managed autocomplete lease.',
  ),
  exception(
    'advanced-pdf-legacy-floating-buttons',
    'advanced-pdf-editor-enhancements/module.css',
    lines('#nsp-floating-pdf-buttons {', '  position: fixed;', '  bottom: 20px;'),
    'Legacy parity source retained outside the feature registry during P0/P1; its floating toolbar remains quarantined.',
  ),
  exception(
    'advanced-pdf-legacy-sticky-preview',
    'advanced-pdf-editor-enhancements/module.css',
    lines('.is-sticky {', '  position: fixed;', '  top: 0;'),
    'Legacy parity source retained outside the feature registry during P0/P1; its sticky preview rule remains quarantined.',
  ),
  managed(
    'color-theme-switcher-fallback',
    'color-theme/module.entry.ts',
    lines(
      '    :host(.nsp-color-theme-switcher-fallback) {',
      '      margin: 0 !important;',
      '      position: fixed !important;',
    ),
    lines(
      '  const shadowSurface = createShadowSurface({',
      '    document: ownerDocument,',
      "    owner: 'color-theme',",
      "    slot: 'header-switcher',",
    ),
    'The fallback selector is encapsulated in the color-theme switcher ShadowRoot and its managed surface is released at unmount.',
  ),
  managed(
    'color-theme-switcher-quick-link-anchor',
    'color-theme/module.entry.ts',
    lines(
      '    :host(.nsp-color-theme-switcher-anchored) {',
      '      align-items: flex-start !important;',
      '      height: var(--nsp-switcher-trigger-height) !important;',
      '      margin: 0 !important;',
      '      position: fixed !important;',
    ),
    lines(
      '  const shadowSurface = createShadowSurface({',
      '    document: ownerDocument,',
      "    owner: 'color-theme',",
      "    slot: 'header-switcher',",
    ),
    'The quick-link surface is encapsulated in the same managed ShadowRoot and released with the switcher lifecycle.',
  ),
  exception(
    'color-theme-native-bottom-action-bar',
    'color-theme/module.entry.ts',
    lines(
      '      min-height: 58px !important;',
      '      padding: 10px 24px 14px !important;',
      '      position: fixed !important;',
      '      right: 0 !important;',
    ),
    'Native NetSuite .uir-buttons-bottom is repositioned by an explicit theme option; it is not a RaccoDeck-owned overlay host.',
  ),
  exception(
    'field-option-inspector-field-finder-toast',
    'field-option-inspector/module.entry.ts',
    lines(
      "  Object.assign(toast.style, { background: '#17324d', borderRadius: '4px', bottom: '18px', color: '#fff', padding: '8px 12px', position: 'fixed', right: '18px', zIndex: String(zIndex('critical')) });",
    ),
    'Transient field finder toast notification anchored to viewport bottom-right with automatic timeout removal.',
  ),
  exception(
    'file-cabinet-explorer-context-menu',
    'file-cabinet-explorer/explorer-style.ts',
    lines('.nsp-fc-context-menu {', '  position: fixed;', '  z-index: 90;'),
    'Context menu for file cabinet explorer positioned dynamically at pointer coordinates and dismissed on click or blur.',
  ),
  managed(
    'field-option-inspector-field-finder-palette',
    'field-option-inspector/module.entry.ts',
    lines(
      '    .nsp-field-finder-palette{background:#fff;border:1px solid #6b8ebf;border-radius:4px;box-shadow:0 8px 22px rgba(15,35,65,.18);box-sizing:border-box;color:#172b4d;font:13px Arial,sans-serif;margin:0;max-width:calc(100vw - 24px);position:fixed;z-index:${zIndex(\'overlay\')}}',
    ),
    lines(
      '  const surface = createShadowSurface({',
      '    document,',
      "    owner: 'field-option-inspector',",
      '    slot: `field-finder-${filter.id}`,',
      '    css: shadowCss,',
      '    // Classic Results wrappers create their own raised stacking context. The',
      '    // floating Finder must overlay that content while native menus stay above it.',
      '    layer: OVERLAY_LAYER.overlay,',
    ),
    'The floating Field Finder owns a managed Shadow surface above raised Results content, below native menus, and releases its exact surface on lifecycle cleanup.',
  ),
  exception(
    'copy-smart-link-clipboard-fallback',
    'copy-smart-link/module.entry.ts',
    lines("    textarea.style.position = 'fixed';", "    textarea.style.opacity = '0';"),
    'The temporary textarea is an invisible clipboard fallback, appended only for the synchronous copy operation and removed immediately afterwards.',
  ),
  managed(
    'focus-mode-hotspot',
    'focus-mode/module.entry.ts',
    lines(':host {', '  position: fixed;', '  top: 0;'),
    lines(
      '  const surface = createShadowSurface({',
      '    document: doc,',
      "    owner: 'focus-mode',",
      "    slot: 'hotspot',",
    ),
    'The hotspot is encapsulated in a dedicated focus-mode ShadowRoot whose managed surface owns its cleanup.',
  ),
  managed(
    'in-search-preview-docked-panel',
    'in-search-preview/lifecycle-entry.ts',
    lines(
      '#nsp-isp-surface{position:fixed;bottom:0;left:0;width:100%}',
    ),
    lines(
      '  const shadowSurface = createShadowSurface({',
      '    document: root,',
      "    owner: 'in-search-preview',",
      "    slot: 'docked-preview',",
    ),
    'The docked preview container is appended to its dedicated panel lease and the lifecycle scope releases that lease.',
  ),
  managed(
    'gl-impact-quick-view-drawer',
    'gl-impact-quick-view/module.entry.ts',
    lines(
      '    .nsp-gl-drawer {',
      '      position: fixed;',
      '      top: 0;',
    ),
    lines(
      '  overlay = claimOverlay({',
      '    document: doc,',
      "    owner: 'gl-impact-quick-view',",
      "    slot: 'drawer',",
    ),
    'The GL Impact drawer is mounted in a dedicated managed panel lease that is released on close and feature cleanup.',
  ),
  managed(
    'soap-log-payload-modal',
    'soap-log-modal-viewer/module.entry.ts',
    lines(
      "  modal.setAttribute('data-testid', 'soap-xml-modal');",
      "  modal.style.position = 'fixed';",
      "  modal.style.top = '10%';",
    ),
    lines(
      '  const overlay = createShadowSurface({',
      '    document: doc,',
      "    owner: 'soap-log-modal-viewer',",
      "    slot: 'payload',",
    ),
    'The SOAP payload modal uses a dedicated managed Shadow surface and its close path releases that lease.',
  ),
  managed(
    'role-account-switcher-popover',
    'role-account-switcher/module.entry.ts',
    lines(
      '  Object.assign(host.style, {',
      '    left: `${left}px`,',
      "    position: 'fixed',",
    ),
    lines(
      '  try {',
      '    state.lease = claimOverlay({',
      '      document: root,',
      "      owner: FEATURE_ID,",
      "      slot: 'role-account-popover',",
    ),
    'The anchored switcher is mounted in a dedicated singleton overlay lease, repositioned from its native trigger, and released on every close or disable path.',
  ),
  managed(
    'production-submission-guard-modal',
    'production-submission-guard/module.entry.ts',
    lines(
      '      :host {',
      '        position: fixed;',
      '        inset: 0;',
    ),
    lines(
      '  const surface = createShadowSurface({',
      '    document: options.doc,',
      "    owner: 'production-submission-guard',",
      "    slot: 'modal',",
    ),
    'The production submission guard modal is hosted in a dedicated managed Shadow surface and released on confirm or cancel.',
  ),
  exception(
    'workflow-searcher-legacy-search-modal',
    'workflow-searcher/style.css',
    lines('#nsp-wf-search-modal {', '  position: fixed;', '  top: 50%;'),
    'Legacy parity source retained outside the feature registry during P0/P1; its search modal remains quarantined.',
  ),
  exception(
    'workflow-searcher-legacy-progress-modal',
    'workflow-searcher/style.css',
    lines('#nsp-wf-progress-modal {', '  position: fixed;', '  top: 50%;'),
    'Legacy parity source retained outside the feature registry during P0/P1; its progress modal remains quarantined.',
  ),
  managed(
    'workflow-explorer-modal',
    'workflow-field-finder/workflow-explorer.ts',
    lines(
      '    :host {',
      '      position: fixed; inset: clamp(112px, 12vh, 160px) 7vw 7vh; display: none;',
    ),
    lines(
      '    this.#modalLease ??= claimOverlay({',
      '      document: this.#hostDocument,',
      '      owner: OVERLAY_OWNER,',
      '      slot: MODAL_OVERLAY_SLOT,',
    ),
    'Workflow Explorer appends the modal to its dedicated modal lease and releases that lease whenever it hides.',
  ),
  exception(
    'account-id-clipboard-fallback',
    'account-id-display/module.entry.ts',
    lines(
      '    textarea.value = value;',
      "    textarea.style.position = 'fixed';",
      "    textarea.style.opacity = '0';",
    ),
    'Invisible short-lived off-screen textarea used only as a clipboard fallback; it is not a visible overlay surface.',
  ),
  managed(
    'contextual-actions-toolbar-popover',
    'contextual-actions-toolbar/module.entry.ts',
    lines(
      '.nsp-qat-popover {',
      '  --nsp-qat-bg: #ffffff;',
      '  --nsp-qat-hover: #f5f5f5;',
      '  --nsp-qat-active: #e9e9e9;',
      '  --nsp-qat-border: #cfcfcf;',
      '  --nsp-qat-text: #161513;',
      '  --nsp-qat-muted: #5f5b56;',
      '  --nsp-qat-focus: #00688c;',
      '  --nsp-qat-shadow: 0 3px 7px rgba(0, 0, 0, 0.22);',
      '  background: var(--nsp-qat-bg);',
      '  border: 1px solid var(--nsp-qat-border);',
      '  border-radius: 3px;',
      '  box-shadow: var(--nsp-qat-shadow);',
      '  color: var(--nsp-qat-text);',
      '  min-width: 252px;',
      '  padding: 6px 0;',
      '  max-height: min(560px, calc(100vh - 20px));',
      '  overflow: auto;',
      '  position: fixed;',
    ),
    lines(
      '  const lease = claimOverlay({',
      '    document: root,',
      "    owner: 'contextual-actions-toolbar',",
      "    slot: 'menu',",
    ),
    'The contextual action popover is appended to a dedicated panel lease and its lease is released whenever the menu closes or the feature disables.',
  ),
  managed(
    'contextual-actions-toolbar-popover-element',
    'contextual-actions-toolbar/module.entry.ts',
    lines(
      "  popover.style.position = 'fixed';",
      "  popover.style.boxSizing = 'border-box';",
    ),
    lines(
      '  const lease = claimOverlay({',
      '    document: root,',
      "    owner: 'contextual-actions-toolbar',",
      "    slot: 'menu',",
    ),
    'The contextual action popover element is attached to a dedicated managed overlay lease and positioned relative to the viewport.',
  ),
  managed(
    'file-cabinet-drag-drop-zone',
    'file-cabinet-drag-drop/module.entry.ts',
    lines(
      '  :host { position:fixed;',
    ),
    lines(
      '  const surface = createShadowSurface({',
      '    document: hostDocument,',
      "    owner: 'file-cabinet-drag-drop',",
      "    slot: 'drop-zone',",
    ),
    'The local preview uses a managed Shadow surface and destroys that exact surface with its lifecycle scope.',
  ),
  managed(
    'active-scripts-hud-drawer',
    'active-scripts-hud/module.entry.ts',
    lines(
      '  const host = activeSurface.host;',
      "  host.style.position = 'fixed';",
      "  host.style.top = '0';",
      "  host.style.right = '0';",
    ),
    lines(
      '  activeSurface = createShadowSurface({',
      '    document: hostDoc,',
      '    owner: OWNER,',
      "    slot: 'drawer',",
    ),
    'The active scripts HUD drawer is hosted in a dedicated managed Shadow surface and released on close.',
  ),
  exception(
    'saved-search-filter-permalinks-clipboard-fallback',
    'saved-search-filter-permalinks/module.entry.ts',
    lines(
      '    textarea.value = url;',
      "    textarea.style.position = 'fixed';",
      "    textarea.style.opacity = '0';",
    ),
    'The temporary textarea is an invisible clipboard fallback, appended only for the synchronous copy operation and removed immediately afterwards.',
  ),
  exception(
    'smart-record-permalink-copy-clipboard-fallback',
    'smart-record-permalink-copy/module.entry.ts',
    lines(
      '    textarea.value = textToCopy;',
      "    textarea.style.position = 'fixed';",
      "    textarea.style.opacity = '0';",
    ),
    'The temporary textarea is an invisible clipboard fallback, appended only for the synchronous copy operation and removed immediately afterwards.',
  ),
  managed(
    'smart-record-permalink-copy-popover',
    'smart-record-permalink-copy/module.entry.ts',
    lines(
      "  host.style.position = 'fixed';",
      '  host.style.top = `${top}px`;',
      '  host.style.left = `${left}px`;',
    ),
    lines(
      '  activeSurface = createShadowSurface({',
      '    document: hostDoc,',
      "    owner: 'smart-record-permalink-copy',",
      "    slot: 'menu',",
    ),
    'The smart record permalink popover is mounted in a dedicated managed Shadow surface and released on close.',
  ),
  managed(
    'saved-search-formula-debugger-modal',
    'saved-search-formula-debugger/module.entry.ts',
    lines(
      '    position: fixed;',
      '    top: 70px;',
      '    right: 24px;',
      '    width: 580px;',
    ),
    "const overlay = claimOverlay({ document: doc, owner: 'saved-search-formula-debugger', slot: 'modal', layer: OVERLAY_LAYER.modal, onRequestClose: owner.dispose });",
    'Modal window owns a managed lease, released by its session and shared close policy.',
  ),
  exception(
    'saved-search-formula-debugger-button',
    'saved-search-formula-debugger/module.entry.ts',
    lines(
      '    position: fixed;',
      '    bottom: 24px;',
      '    right: 180px;',
      '    z-index: 87;',
    ),
    'Floating trigger button for saved search formula debugger, cleaned up with module lifecycle scope.',
  ),
  exception(
    'suiteql-query-visualizer-drawer',
    'suiteql-query-visualizer/module.entry.ts',
    lines(
      '    position: fixed;',
      '    top: 60px;',
      '    right: 20px;',
      '    width: 620px;',
    ),
    'Floating drawer panel for SuiteQL visual query analysis and formatting, dismissed on escape or close.',
  ),
  exception(
    'suiteql-query-visualizer-trigger',
    'suiteql-query-visualizer/module.entry.ts',
    lines(
      '    position: fixed;',
      '    bottom: 24px;',
      '    right: 24px;',
      '    z-index: 87;',
    ),
    'Floating launch trigger button for SuiteQL query visualizer, cleaned up with module lifecycle scope.',
  ),
];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:css|ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

function indexesOf(source: string, fingerprint: string): number[] {
  const indexes: number[] = [];
  let cursor = 0;
  while (cursor <= source.length - fingerprint.length) {
    const index = source.indexOf(fingerprint, cursor);
    if (index < 0) break;
    indexes.push(index);
    cursor = index + Math.max(1, fingerprint.length);
  }
  return indexes;
}

function collectFixed(path: string, source: string): FixedOccurrence[] {
  const occurrences = new Map<string, FixedOccurrence>();
  for (const pattern of FIXED_PATTERNS) {
    const matcher = new RegExp(pattern.source, pattern.flags);
    for (const match of source.matchAll(matcher)) {
      const start = match.index ?? -1;
      if (start < 0) continue;
      const end = start + match[0].length;
      occurrences.set(String(start) + ':' + String(end), {
        end,
        path,
        start,
        token: match[0],
      });
    }
  }
  return [...occurrences.values()].sort((a, b) => a.start - b.start);
}

function occurrenceKey(occurrence: FixedOccurrence): string {
  return occurrence.path + ':' + String(occurrence.start) + ':' + String(occurrence.end);
}

describe('managed overlay adoption policy', () => {
  it('covers every fixed surface exactly once with a bounded managed proof or documented exception', () => {
    const sources = new Map<string, string>(
      sourceFiles(MODULE_ROOT).map((path): [string, string] => [
        relative(MODULE_ROOT, path).replaceAll('\\', '/'),
        readFileSync(path, 'utf8').replaceAll('\r\n', '\n'),
      ]),
    );
    const occurrences = [...sources].flatMap(([path, source]) => collectFixed(path, source));
    const coverage = new Map<string, string[]>(
      occurrences.map((occurrence): [string, string[]] => [occurrenceKey(occurrence), []]),
    );
    const ids = new Set<string>();
    const errors: string[] = [];

    for (const contract of SURFACES) {
      if (ids.has(contract.id)) errors.push('Duplicate contract id: ' + contract.id);
      ids.add(contract.id);
      if (contract.fingerprint.length < 20 || contract.fingerprint.length > MAX_FINGERPRINT_LENGTH) {
        errors.push(contract.id + ': surface fingerprint is not bounded.');
      }

      const source = sources.get(contract.path);
      if (!source) {
        errors.push(contract.id + ': missing source ' + contract.path + '.');
        continue;
      }
      const indexes = indexesOf(source, contract.fingerprint);
      if (indexes.length !== 1) {
        errors.push(contract.id + ': surface fingerprint matched ' + String(indexes.length) + ' times.');
        continue;
      }
      const start = indexes[0];
      const end = start + contract.fingerprint.length;
      const owned = occurrences.filter((occurrence) =>
        occurrence.path === contract.path &&
        occurrence.start >= start &&
        occurrence.end <= end);
      if (owned.length !== 1) {
        errors.push(contract.id + ': fingerprint contains ' + String(owned.length) + ' fixed declarations.');
      } else {
        coverage.get(occurrenceKey(owned[0]))?.push(contract.id);
      }

      if (contract.mode === 'managed') {
        const proof = contract.proof ?? '';
        if (proof.length < 20 || proof.length > MAX_FINGERPRINT_LENGTH) {
          errors.push(contract.id + ': manager proof fingerprint is not bounded.');
        }
        if (!MANAGER_API.test(proof)) {
          errors.push(contract.id + ': proof does not name the shared overlay manager.');
        }
        const proofCount = indexesOf(source, proof).length;
        if (proofCount !== 1) {
          errors.push(contract.id + ': manager proof matched ' + String(proofCount) + ' times.');
        }
      } else if (contract.proof) {
        errors.push(contract.id + ': exceptions cannot carry manager proof.');
      }
      if (contract.note.length < 30) {
        errors.push(contract.id + ': contract rationale is not descriptive enough.');
      }
    }

    for (const occurrence of occurrences) {
      const owners = coverage.get(occurrenceKey(occurrence)) ?? [];
      if (owners.length !== 1) {
        errors.push(
          occurrence.path + ':' + String(occurrence.start) + ' (' + occurrence.token +
          ') is covered by ' + String(owners.length) + ' contracts' +
          (owners.length ? ': ' + owners.join(', ') : '') + '.',
        );
      }
    }

    expect(errors).toEqual([]);
  });
});
