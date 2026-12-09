import { copyTextToClipboard } from '../dom/clipboard';
import { t } from '../../ui/i18n';
import { getUatStepsForStyle, type NetSuiteUiStyle } from '../feature-guides';
import { enrichedModuleGuides, type EnrichedModuleGuide } from '../generated/module-guides';
import { createSvgIcon } from '../icons/svg-icon';
import { detectNetSuiteUiMode } from '../netsuite/ui-mode';
import { OVERLAY_LANE, OVERLAY_LAYER } from './overlay-layer-manager';
import { createShadowSurface, type ShadowSurface } from './shadow-surface';

export interface UatCompanionOptions {
  document?: Document;
  initialFeatureId?: string;
  onClose?: () => void;
}

export interface UatCompanionHandle {
  close: () => void;
  isOpen: () => boolean;
  selectFeature: (featureId: string) => void;
}

let activeCompanionSurface: ShadowSurface | null = null;
let activeCompanionHandle: UatCompanionHandle | null = null;

const COMPANION_CSS = `
  :host {
    all: initial;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    font-size: 12px;
    line-height: 1.4;
    color: #1e293b;
    box-sizing: border-box;
  }
  *, *::before, *::after {
    box-sizing: border-box;
  }
  .nsp-uat-panel {
    position: fixed;
    bottom: 20px;
    right: 20px;
    width: 380px;
    max-height: calc(100vh - 80px);
    display: flex;
    flex-direction: column;
    background: #ffffff;
    border-radius: 8px;
    box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.2), 0 8px 10px -6px rgba(0, 0, 0, 0.1);
    border: 1px solid #cbd5e1;
    overflow: hidden;
    z-index: 90;
  }
  .nsp-uat-header {
    background: #1e293b;
    color: #f8fafc;
    padding: 10px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    user-select: none;
  }
  .nsp-uat-title-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
    font-size: 13px;
  }
  .nsp-uat-detected-pill {
    padding: 2px 7px;
    font-size: 10px;
    font-weight: 600;
    border-radius: 9999px;
    background: #334155;
    color: #cbd5e1;
    border: 1px solid #475569;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }
  .nsp-uat-close-btn {
    background: transparent;
    border: none;
    color: #94a3b8;
    cursor: pointer;
    padding: 4px;
    border-radius: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: background 0.15s, color 0.15s;
  }
  .nsp-uat-close-btn:hover {
    background: #334155;
    color: #ffffff;
  }
  .nsp-uat-body {
    padding: 12px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .nsp-uat-field-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .nsp-uat-label {
    font-size: 11px;
    font-weight: 600;
    color: #475569;
  }
  .nsp-uat-select {
    width: 100%;
    padding: 6px 8px;
    border-radius: 6px;
    border: 1px solid #cbd5e1;
    font-size: 12px;
    color: #0f172a;
    background: #f8fafc;
  }
  .nsp-uat-select:focus {
    outline: none;
    border-color: #2563eb;
    background: #ffffff;
  }
  .nsp-uat-arch-box {
    padding: 8px 10px;
    border-radius: 6px;
    font-size: 11px;
    line-height: 1.35;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .nsp-uat-arch-box.is-dom-dep {
    background: #fffbeb;
    border: 1px solid #fde68a;
    color: #92400e;
  }
  .nsp-uat-arch-box.is-isolated {
    background: #f0fdf4;
    border: 1px solid #bbf7d0;
    color: #166534;
  }
  .nsp-uat-arch-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-weight: 700;
    font-size: 11px;
  }
  .nsp-uat-tabs {
    display: flex;
    gap: 4px;
    background: #f1f5f9;
    padding: 3px;
    border-radius: 6px;
  }
  .nsp-uat-tab {
    flex: 1;
    text-align: center;
    padding: 4px 6px;
    font-size: 11px;
    font-weight: 500;
    border-radius: 4px;
    border: none;
    background: transparent;
    color: #64748b;
    cursor: pointer;
    transition: all 0.15s ease-in-out;
  }
  .nsp-uat-tab.is-active {
    background: #ffffff;
    color: #0f172a;
    font-weight: 600;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
  }
  .nsp-uat-checklist {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 240px;
    overflow-y: auto;
    padding-right: 4px;
  }
  .nsp-uat-item {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 6px;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    transition: background 0.15s;
    user-select: none;
    cursor: pointer;
  }
  .nsp-uat-item:hover {
    background: #f1f5f9;
  }
  .nsp-uat-item.is-completed {
    background: #f0fdf4;
    border-color: #bbf7d0;
  }
  .nsp-uat-item.is-completed .nsp-uat-item-text {
    text-decoration: line-through;
    color: #64748b;
  }
  .nsp-uat-checkbox {
    margin-top: 2px;
    cursor: pointer;
  }
  .nsp-uat-item-text {
    flex: 1;
    font-size: 11.5px;
    line-height: 1.35;
    color: #1e293b;
  }
  .nsp-uat-empty-steps {
    padding: 16px;
    text-align: center;
    color: #94a3b8;
    font-style: italic;
  }
  .nsp-uat-progress-wrap {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    color: #64748b;
    font-weight: 500;
  }
  .nsp-uat-footer {
    padding: 10px 14px;
    background: #f8fafc;
    border-top: 1px solid #e2e8f0;
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .nsp-uat-copy-btn {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 6px;
    border: none;
    background: #2563eb;
    color: #ffffff;
    font-weight: 600;
    font-size: 11.5px;
    cursor: pointer;
    transition: background 0.15s;
  }
  .nsp-uat-copy-btn:hover {
    background: #1d4ed8;
  }
  .nsp-uat-options-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 6px 10px;
    border-radius: 6px;
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: #475569;
    cursor: pointer;
    transition: background 0.15s;
  }
  .nsp-uat-options-btn:hover {
    background: #f1f5f9;
  }
  .nsp-uat-toast {
    position: absolute;
    bottom: 50px;
    left: 50%;
    transform: translateX(-50%);
    background: #0f172a;
    color: #ffffff;
    padding: 5px 12px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 500;
    box-shadow: 0 4px 6px -1px rgba(0,0,0,0.2);
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.2s ease-in-out;
  }
  .nsp-uat-toast.is-visible {
    opacity: 1;
  }
`;

export function isUatCompanionOpen(): boolean {
  return activeCompanionSurface !== null;
}

export function closeUatCompanion(): void {
  activeCompanionHandle?.close();
}

export function openUatCompanion(options: UatCompanionOptions = {}): UatCompanionHandle {
  if (activeCompanionHandle) {
    if (options.initialFeatureId) {
      activeCompanionHandle.selectFeature(options.initialFeatureId);
    }
    return activeCompanionHandle;
  }

  const doc = options.document ?? document;
  const detectedUi = detectNetSuiteUiMode(doc);
  const detectedStyle: NetSuiteUiStyle =
    detectedUi === 'redwood' ? 'redwood' : detectedUi === 'next' ? 'next' : 'classic';

  const surface = createShadowSurface({
    css: COMPANION_CSS,
    document: doc,
    lane: OVERLAY_LANE.bottomEnd,
    layer: OVERLAY_LAYER.panel,
    owner: 'uat-companion',
    slot: 'companion-panel',
  });

  activeCompanionSurface = surface;

  const shadow = surface.root;
  const panel = doc.createElement('div');
  panel.className = 'nsp-uat-panel';
  panel.setAttribute('data-testid', 'uat-companion-panel');

  // Header
  const header = doc.createElement('div');
  header.className = 'nsp-uat-header';

  const titleWrap = doc.createElement('div');
  titleWrap.className = 'nsp-uat-title-wrap';
  const listIcon = createSvgIcon(doc, 'list-tree', { size: 16 });
  const titleSpan = doc.createElement('span');
  titleSpan.textContent = 'UAT Companion';
  const detectedPill = doc.createElement('span');
  detectedPill.className = 'nsp-uat-detected-pill';
  detectedPill.textContent = `${detectedStyle.toUpperCase()} UI`;
  detectedPill.title = `Host page detected as NetSuite ${detectedStyle} interface`;

  titleWrap.append(listIcon, titleSpan, detectedPill);

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'nsp-uat-close-btn';
  closeBtn.title = 'Close UAT Companion';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.append(createSvgIcon(doc, 'close', { size: 14 }));
  closeBtn.onclick = () => handle.close();

  header.append(titleWrap, closeBtn);
  panel.append(header);

  // Body
  const body = doc.createElement('div');
  body.className = 'nsp-uat-body';

  // Feature selection
  const featureGroup = doc.createElement('div');
  featureGroup.className = 'nsp-uat-field-group';
  const featureLabel = doc.createElement('label');
  featureLabel.className = 'nsp-uat-label';
  featureLabel.textContent = 'Tested Feature';

  const featureSelect = doc.createElement('select');
  featureSelect.className = 'nsp-uat-select';
  featureSelect.setAttribute('data-testid', 'uat-feature-select');

  const guideEntries = Object.values(enrichedModuleGuides).filter(
    (g) => g.maturity !== 'absorbed',
  );

  guideEntries.sort((a, b) => a.title.localeCompare(b.title));

  guideEntries.forEach((g) => {
    const opt = doc.createElement('option');
    opt.value = g.id;
    opt.textContent = `${g.title} (${g.id})`;
    featureSelect.appendChild(opt);
  });

  featureGroup.append(featureLabel, featureSelect);
  body.append(featureGroup);

  // Architecture Box (DOM dependent vs Command Center Isolated)
  const archBox = doc.createElement('div');
  archBox.className = 'nsp-uat-arch-box';
  archBox.setAttribute('data-testid', 'uat-arch-box');
  body.append(archBox);

  // Style Tabs
  const tabsWrap = doc.createElement('div');
  tabsWrap.className = 'nsp-uat-tabs';
  tabsWrap.setAttribute('data-testid', 'uat-style-tabs');

  const styles: NetSuiteUiStyle[] = ['all', 'classic', 'redwood', 'next'];
  let currentStyle: NetSuiteUiStyle = detectedStyle;

  const tabButtons: Map<NetSuiteUiStyle, HTMLButtonElement> = new Map();

  styles.forEach((st) => {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `nsp-uat-tab ${st === currentStyle ? 'is-active' : ''}`;
    btn.textContent = st === 'all' ? 'All Styles' : st === 'classic' ? 'Classic' : st === 'redwood' ? 'Redwood' : 'Next';
    btn.onclick = () => {
      currentStyle = st;
      tabButtons.forEach((b, k) => b.classList.toggle('is-active', k === st));
      renderChecklist();
    };
    tabButtons.set(st, btn);
    tabsWrap.append(btn);
  });
  body.append(tabsWrap);

  // Progress Bar / Counter
  const progressWrap = doc.createElement('div');
  progressWrap.className = 'nsp-uat-progress-wrap';
  const progressLabel = doc.createElement('span');
  progressLabel.textContent = 'Checklist Progress';
  const progressCount = doc.createElement('span');
  progressCount.setAttribute('data-testid', 'uat-progress-count');
  progressWrap.append(progressLabel, progressCount);
  body.append(progressWrap);

  // Checklist Container
  const checklist = doc.createElement('div');
  checklist.className = 'nsp-uat-checklist';
  checklist.setAttribute('data-testid', 'uat-checklist');
  body.append(checklist);

  panel.append(body);

  // Footer Actions
  const footer = doc.createElement('div');
  footer.className = 'nsp-uat-footer';

  const copyReportBtn = doc.createElement('button');
  copyReportBtn.type = 'button';
  copyReportBtn.className = 'nsp-uat-copy-btn';
  copyReportBtn.setAttribute('data-testid', 'uat-copy-report-btn');
  copyReportBtn.append(createSvgIcon(doc, 'clipboard', { size: 14 }));
  const copyBtnLabel = doc.createElement('span');
  copyBtnLabel.textContent = 'Copy UAT Report';
  copyReportBtn.append(copyBtnLabel);

  const optionsBtn = doc.createElement('button');
  optionsBtn.type = 'button';
  optionsBtn.className = 'nsp-uat-options-btn';
  optionsBtn.title = 'Open Documentation in Extension Tab';
  optionsBtn.setAttribute('aria-label', 'Open Documentation in Extension Tab');
  optionsBtn.append(createSvgIcon(doc, 'external-link', { size: 14 }));

  footer.append(copyReportBtn, optionsBtn);
  panel.append(footer);

  // Toast
  const toast = doc.createElement('div');
  toast.className = 'nsp-uat-toast';
  panel.append(toast);

  shadow.append(panel);

  const checkedSteps = new Set<string>();

  function showToast(msg: string): void {
    toast.textContent = msg;
    toast.classList.add('is-visible');
    setTimeout(() => {
      toast.classList.remove('is-visible');
    }, 2000);
  }

  function getActiveGuide(): EnrichedModuleGuide | undefined {
    return enrichedModuleGuides[featureSelect.value];
  }

  function updateArchBox(guide: EnrichedModuleGuide): void {
    archBox.className = `nsp-uat-arch-box ${guide.isDomDependent ? 'is-dom-dep' : 'is-isolated'}`;
    const badge = doc.createElement('div');
    badge.className = 'nsp-uat-arch-badge';
    const icon = createSvgIcon(doc, guide.isDomDependent ? 'warning' : 'shield', { size: 13 });
    const text = doc.createElement('span');
    text.textContent = guide.isDomDependent ? 'DOM & CSS Dependent' : 'Command Center Isolated';
    badge.append(icon, text);

    const desc = doc.createElement('div');
    desc.textContent = guide.isDomDependent
      ? 'Directly queries or injects into host NetSuite DOM/CSS. Style compliance (Classic / Redwood / Next) is critical.'
      : 'Executes inside isolated Command Center shell. Original page UI style is non-restrictive.';

    archBox.replaceChildren(badge, desc);
  }

  function renderChecklist(): void {
    const guide = getActiveGuide();
    if (!guide) {
      checklist.innerHTML = '<div class="nsp-uat-empty-steps">No feature selected</div>';
      progressCount.textContent = '0 / 0';
      return;
    }

    updateArchBox(guide);

    const steps = getUatStepsForStyle(
      {
        ...guide,
        featureId: guide.id,
        failSignals: [...guide.failSignals],
        passCriteria: [...guide.passCriteria],
        uatSteps: [...guide.uatSteps],
        screenshotSlots: [],
        safetyNotes: [],
        prerequisites: [],
        everydayUse: [],
      },
      currentStyle,
    );

    checklist.innerHTML = '';
    if (steps.length === 0) {
      checklist.innerHTML = '<div class="nsp-uat-empty-steps">No specific UAT steps for this style filter.</div>';
      progressCount.textContent = '0 / 0';
      return;
    }

    let completed = 0;

    steps.forEach((step, idx) => {
      const stepKey = `${guide.id}:${idx}:${step}`;
      const isDone = checkedSteps.has(stepKey);
      if (isDone) completed++;

      const item = doc.createElement('div');
      item.className = `nsp-uat-item ${isDone ? 'is-completed' : ''}`;

      const cb = doc.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'nsp-uat-checkbox';
      cb.checked = isDone;

      const label = doc.createElement('span');
      label.className = 'nsp-uat-item-text';
      label.textContent = step;

      const toggle = () => {
        if (checkedSteps.has(stepKey)) {
          checkedSteps.delete(stepKey);
        } else {
          checkedSteps.add(stepKey);
        }
        renderChecklist();
      };

      cb.onchange = (e) => {
        e.stopPropagation();
        toggle();
      };
      item.onclick = () => toggle();

      item.append(cb, label);
      checklist.append(item);
    });

    const percent = Math.round((completed / steps.length) * 100);
    progressCount.textContent = `${completed} / ${steps.length} (${percent}%)`;
  }

  copyReportBtn.onclick = async () => {
    const guide = getActiveGuide();
    if (!guide) return;

    const steps = getUatStepsForStyle(
      {
        ...guide,
        featureId: guide.id,
        failSignals: [...guide.failSignals],
        passCriteria: [...guide.passCriteria],
        uatSteps: [...guide.uatSteps],
        screenshotSlots: [],
        safetyNotes: [],
        prerequisites: [],
        everydayUse: [],
      },
      currentStyle,
    );

    let completed = 0;
    const checklistMarkdown = steps
      .map((step, idx) => {
        const isDone = checkedSteps.has(`${guide.id}:${idx}:${step}`);
        if (isDone) completed++;
        return `- [${isDone ? 'x' : ' '}] ${step}`;
      })
      .join('\n');

    const report = [
      `### ${t('guideUatReportTitle', 'Self-reported checklist')}: ${guide.title} (\`${guide.id}\`)`,
      `- **${t('uatCompanionRequestedFilter', 'Requested UI filter')}**: ${currentStyle.toUpperCase()} (${t('uatCompanionDetectedShellHint', 'Detected shell hint')}: ${detectedStyle.toUpperCase()})`,
      `- **DOM Architecture**: ${guide.isDomDependent ? 'DOM & CSS Dependent (Strict Mode)' : 'Command Center Isolated (Shell Mode)'}`,
      `- **Page URL**: ${doc.location?.href ?? 'N/A'}`,
      `- **${t('guideUatReportTestDate', 'Report date')}**: ${new Date().toISOString()}`,
      `- **Completion**: ${completed} / ${steps.length} ${t('guideUatReportStepsValidated', 'steps marked by user')} (${Math.round((completed / (steps.length || 1)) * 100)}%)`,
      t('uatCompanionManualEvidenceNote', 'Checked boxes are manual self-reports, not automatic qualification evidence. Unchecked steps remain unvalidated. Source, build, browser and NetSuite profile receipts are required separately.'),
      '',
      '#### Checklist Results',
      checklistMarkdown || '- No steps recorded.',
      '',
      '---',
      '*Generated via RaccoDeck In-Page UAT Companion.*',
    ].join('\n');

    try {
      await copyTextToClipboard(report, doc);
      showToast('UAT Report copied to clipboard!');
    } catch {
      showToast('Failed to copy to clipboard.');
    }
  };

  optionsBtn.onclick = () => {
    const guide = getActiveGuide();
    if (!guide) return;
    try {
      const url =
        typeof browser !== 'undefined' && browser.runtime?.getURL
          ? browser.runtime.getURL(`/options.html#/guides?feature=${guide.id}`)
          : `options.html#/guides?feature=${guide.id}`;
      doc.defaultView?.open(url, '_blank');
    } catch {
      // Ignore
    }
  };

  featureSelect.onchange = () => {
    checkedSteps.clear();
    renderChecklist();
  };

  if (options.initialFeatureId && enrichedModuleGuides[options.initialFeatureId]) {
    featureSelect.value = options.initialFeatureId;
  } else if (guideEntries.length > 0) {
    featureSelect.value = guideEntries[0].id;
  }

  renderChecklist();

  const handle: UatCompanionHandle = {
    close() {
      surface.destroy();
      activeCompanionSurface = null;
      activeCompanionHandle = null;
      options.onClose?.();
    },
    isOpen() {
      return activeCompanionSurface !== null;
    },
    selectFeature(featureId: string) {
      if (enrichedModuleGuides[featureId]) {
        featureSelect.value = featureId;
        checkedSteps.clear();
        renderChecklist();
      }
    },
  };

  activeCompanionHandle = handle;
  return handle;
}
