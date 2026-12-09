import { createRedwoodButton, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { t } from '../../ui/i18n';

export type FieldHelpTab = 'overview' | 'help' | 'value' | 'options' | 'actions' | 'audit' | 'code' | 'scripts';

interface FieldHelpLayoutNodes {
  section: HTMLElement;
  banner: HTMLElement;
  titleWrap: HTMLElement;
  copyId: HTMLButtonElement;
  copyValue: HTMLButtonElement;
  copyText?: HTMLButtonElement;
  valueNode: HTMLElement;
  textNode: HTMLElement;
  body: HTMLElement;
  helpPanel: HTMLElement;
  inspector: HTMLElement;
  flagBar: HTMLElement;
  editor: HTMLElement;
  optionsPanel: HTMLElement;
  auditPanel: HTMLElement;
  codePanel: HTMLElement;
  scriptsPanel: HTMLElement;
  status: HTMLElement;
  customizeAction?: HTMLElement;
  directEditArea?: HTMLElement;
  hasDirectEdit?: boolean;
}

/** Presentation-only excerpt. The runtime reader and raw clipboard value stay unchanged. */
function fieldHelpExcerpt(value: string, length: number): string {
  if (value.length <= length) return value;
  return value.slice(0, length).replace(/[\uD800-\uDBFF]$/, '') + '\u2026';
}

/** Reparents real controls once. Translation and tab switches never recreate drafts. */
export function createFieldHelpTabbedLayout(
  nodes: FieldHelpLayoutNodes,
  nativeHelp: string,
  readOnly: boolean,
  signal: AbortSignal,
  identity: string,
  onTabSelected?: (tab: FieldHelpTab) => void,
): { refreshLocale(): void; update(value: string, text: string, hasOptions: boolean, targetUrl?: string, hasAudit?: boolean, hasScripts?: boolean): void } {
  const doc = nodes.section.ownerDocument;
  const current = doc.createElement('div');
  current.className = 'nsp-afh__current-value';

  const valueRow = nodes.valueNode.parentElement!;
  const textRow = nodes.textNode.parentElement!;

  const valueLabel = valueRow.querySelector<HTMLElement>('.nsp-afh__field-label');
  if (valueLabel) {
    valueLabel.className = 'nsp-afh__badge-tag nsp-afh__val-tag';
  }
  const textLabel = textRow.querySelector<HTMLElement>('.nsp-afh__field-label');
  if (textLabel) {
    textLabel.className = 'nsp-afh__badge-tag nsp-afh__txt-tag';
  }

  const valueActions = doc.createElement('div');
  valueActions.className = 'nsp-afh__row-actions nsp-afh__value-actions';
  const readValue = createRedwoodButton(doc, { label: '', variant: 'ghost', icon: 'chevron-right' });
  readValue.dataset.testid = 'advanced-field-help-read-value';
  readValue.hidden = readValue.disabled = true;
  valueActions.append(readValue, nodes.copyValue);
  valueRow.append(valueActions);

  if (nodes.copyText) {
    const textActions = doc.createElement('div');
    textActions.className = 'nsp-afh__row-actions';
    textActions.append(nodes.copyText);
    textRow.append(textActions);
    nodes.copyText.dataset.variant = 'ghost';
  }

  current.append(valueRow, textRow);
  nodes.copyId.dataset.variant = 'ghost';
  nodes.copyValue.dataset.variant = 'ghost';
  if (!nodes.titleWrap.contains(nodes.copyId)) {
    const idChip = nodes.titleWrap.querySelector('.nsp-afh__field-id-chip') ?? nodes.titleWrap;
    idChip.append(nodes.copyId);
  }
  nodes.banner.replaceChildren(nodes.titleWrap, current);

  const dock = doc.createElement('aside');
  dock.className = 'nsp-afh__help-dock';
  const dockHeader = doc.createElement('div');
  dockHeader.className = 'nsp-afh__help-dock-header';
  const dockTitle = doc.createElement('strong');
  const dockActions = doc.createElement('div');
  dockActions.className = 'nsp-afh__actions';
  const readHelp = createRedwoodButton(doc, { label: '', variant: 'ghost', icon: 'chevron-right' });
  readHelp.dataset.testid = 'advanced-field-help-read-help';
  readHelp.hidden = readHelp.disabled = !nativeHelp;
  if (nodes.customizeAction) dockActions.append(nodes.customizeAction);
  dockActions.append(readHelp);
  dockHeader.append(dockTitle, dockActions);
  const helpPreview = doc.createElement('div');
  helpPreview.className = 'nsp-afh__help-preview';
  dock.append(dockHeader, helpPreview);

  const tabs = doc.createElement('div');
  tabs.className = 'nsp-afh__tabs';
  tabs.setAttribute('role', 'tablist');
  const actions = doc.createElement('div');
  actions.className = 'nsp-afh__actions-content';
  if (nodes.directEditArea) actions.append(nodes.directEditArea);
  actions.append(nodes.flagBar, nodes.editor);
  const reader = doc.createElement('div');
  reader.className = 'nsp-afh__value-reader';
  const valueHint = doc.createElement('p');
  valueHint.className = 'nsp-afh__reader-hint';
  const fullValueLabel = doc.createElement('h3');
  const fullValue = doc.createElement('div');
  fullValue.className = 'nsp-afh__full-value';
  const fullTextLabel = doc.createElement('h3');
  const fullText = doc.createElement('div');
  fullText.className = 'nsp-afh__full-text';
  reader.append(valueHint, fullValueLabel, fullValue, fullTextLabel, fullText);
  const definitions: [FieldHelpTab, string, string, HTMLElement][] = [
    ['overview', 'advancedFieldHelpOverview', 'Overview', nodes.inspector],
    ['help', 'advancedFieldHelpHelpTab', 'Help', nodes.helpPanel],
    ['value', 'advancedFieldHelpValueTab', 'Value', reader],
    ['options', 'advancedFieldHelpSelectOptions', 'Select options', nodes.optionsPanel],
    ['actions', 'advancedFieldHelpActions', 'Actions', actions],
    ['audit', 'advancedFieldHelpAuditTab', 'Audit', nodes.auditPanel],
    ['code', 'advancedFieldHelpCodeTab', 'Code', nodes.codePanel],
    ['scripts', 'advancedFieldHelpScriptsTab', 'Scripts', nodes.scriptsPanel],
  ];
  const entries = definitions.map(([id, key, fallback, content]) => {
    const button = createRedwoodButton(doc, { label: '', variant: 'ghost', className: 'nsp-afh__tab' });
    button.dataset.testid = `advanced-field-help-tab-${id}`;
    button.id = `${identity}-tab-${id}`;
    button.setAttribute('role', 'tab');
    const panel = doc.createElement('div');
    panel.className = 'nsp-afh__tab-panel';
    panel.dataset.testid = `advanced-field-help-panel-${id}`;
    panel.id = `${identity}-panel-${id}`;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);
    panel.tabIndex = 0;
    panel.append(content);
    button.setAttribute('aria-controls', panel.id);
    tabs.append(button);
    return { id, key, fallback, button, panel, available: id !== 'value'
      && (id !== 'actions' || !readOnly || Boolean(nodes.hasDirectEdit)) && (id !== 'help' || Boolean(nativeHelp))
      && (id !== 'audit' || false) && (id !== 'scripts' || false) };
  });
  nodes.body.replaceChildren(...entries.map((entry) => entry.panel));
  nodes.section.replaceChildren(nodes.banner, dock, tabs, nodes.body, nodes.status);

  const positions = new Map<FieldHelpTab, number>();
  let active: FieldHelpTab = 'overview';
  let availableValue = '';
  let availableText = '';
  let contentRequiresReader = false;
  let renderedOverflow = false;
  let readerMounted = false;
  const hasDistinctDisplayText = () => Boolean(availableText
    && availableText.replace(/\s+/g, ' ').trim() !== availableValue.replace(/\s+/g, ' ').trim());
  const renderReader = () => {
    // Only build the large reading nodes when requested, and never interpret HTML.
    readerMounted = true;
    const value = availableValue || t('advancedFieldHelpEmpty', '(empty)');
    if (fullValue.textContent !== value) fullValue.textContent = value;
    const showText = hasDistinctDisplayText();
    fullText.hidden = fullTextLabel.hidden = !showText;
    if (showText && fullText.textContent !== availableText) fullText.textContent = availableText;
    if (!showText) fullText.textContent = '';
  };
  const renderTabs = () => {
    for (const entry of entries) {
      const selected = entry.id === active;
      entry.button.hidden = !entry.available;
      entry.button.disabled = !entry.available;
      entry.button.tabIndex = selected ? 0 : -1;
      entry.button.setAttribute('aria-selected', String(selected));
      entry.panel.hidden = !selected;
    }
  };
  const selectTab = (id: FieldHelpTab, focus: 'tab' | 'panel' | 'none' = 'none') => {
    const entry = entries.find((candidate) => candidate.id === id);
    if (signal.aborted || !entry?.available) return;
    if (active !== id) {
      positions.set(active, nodes.body.scrollTop);
      active = id;
      if (active === 'value') renderReader();
      renderTabs();
      nodes.body.scrollTop = positions.get(id) ?? 0;
      scheduleMeasurement();
    }
    if (focus === 'tab') entry.button.focus({ preventScroll: true });
    else if (focus === 'panel') entry.panel.focus({ preventScroll: true });
    onTabSelected?.(id);
  };
  const cleanups: (() => void)[] = [];
  const listen = (element: HTMLElement, type: string, listener: EventListener) => {
    element.addEventListener(type, listener);
    cleanups.push(() => element.removeEventListener(type, listener));
  };
  for (const entry of entries) {
    listen(entry.button, 'click', () => selectTab(entry.id));
    listen(entry.button, 'keydown', (event) => {
      const keyEvent = event as KeyboardEvent;
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(keyEvent.key)) return;
      keyEvent.preventDefault();
      const visible = entries.filter((candidate) => candidate.available);
      const index = visible.indexOf(entry);
      const next = keyEvent.key === 'Home' ? 0 : keyEvent.key === 'End' ? visible.length - 1
        : (index + (keyEvent.key === 'ArrowRight' ? 1 : -1) + visible.length) % visible.length;
      selectTab(visible[next].id, 'tab');
    });
  }
  listen(readHelp, 'click', () => selectTab('help', 'panel'));
  listen(readValue, 'click', () => selectTab('value', 'panel'));
  readHelp.setAttribute('aria-controls', `${identity}-panel-help`);
  readValue.setAttribute('aria-controls', `${identity}-panel-value`);
  const reconcileAvailability = () => {
    const valueEntry = entries.find((entry) => entry.id === 'value')!;
    // Resizing must not evict a reader while the user is reading/copying it.
    const needed = contentRequiresReader || renderedOverflow
      || (active === 'value' && Boolean(availableValue || availableText));
    const changed = valueEntry.available !== needed;
    const focused = (nodes.section.getRootNode() as ShadowRoot).activeElement;
    if (changed) {
      valueEntry.available = needed;
      readValue.hidden = readValue.disabled = !needed;
    }
    if (!entries.find((entry) => entry.id === active)?.available) {
      const restoreFocus = entries.some((entry) => entry.button === focused || entry.panel.contains(focused));
      selectTab('overview', restoreFocus ? 'tab' : 'none');
    } else if (changed) {
      renderTabs();
      if (!needed && focused === readValue) selectTab(active, 'tab');
    }
  };
  const view = doc.defaultView;
  let pendingFrame: number | undefined;
  const measureOverflow = () => {
    pendingFrame = undefined;
    if (signal.aborted || !nodes.section.isConnected) return;
    // The CSS clamp also depends on available width/height and translated labels,
    // not just the raw character/newline count. Only inspect these owned nodes.
    const clipped = Boolean(availableValue || availableText) && [nodes.valueNode, nodes.textNode].some((node) =>
      !node.parentElement?.hidden && node.clientWidth > 0 && node.clientHeight > 0
      && (node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1));
    renderedOverflow = clipped;
    reconcileAvailability();
  };
  function scheduleMeasurement(): void {
    if (signal.aborted || !view || pendingFrame !== undefined) return;
    pendingFrame = view.requestAnimationFrame(measureOverflow);
  }
  const ResizeObserverConstructor = view?.ResizeObserver;
  const resizeObserver = ResizeObserverConstructor ? new ResizeObserverConstructor(scheduleMeasurement) : undefined;
  for (const node of [nodes.section, nodes.valueNode, nodes.textNode]) resizeObserver?.observe(node);
  view?.addEventListener('resize', scheduleMeasurement, { passive: true });
  const dispose = () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    resizeObserver?.disconnect();
    view?.removeEventListener('resize', scheduleMeasurement);
    if (pendingFrame !== undefined) view?.cancelAnimationFrame(pendingFrame);
    pendingFrame = undefined;
  };
  signal.addEventListener('abort', dispose, { once: true });
  if (signal.aborted) dispose();

  const refreshLocale = () => {
    if (signal.aborted) return;
    tabs.setAttribute('aria-label', t('advancedFieldHelpTabList', 'Field help sections'));
    dockTitle.textContent = t('advancedFieldHelpNativeHelp', 'Native help');
    helpPreview.textContent = nativeHelp ? fieldHelpExcerpt(nativeHelp, 350)
      : t('advancedFieldHelpHelpMissing', 'No native help text was captured for this field.');
    setRedwoodButtonLabel(readHelp, t('advancedFieldHelpReadFullHelp', 'Read full help'));
    setRedwoodButtonLabel(readValue, t('advancedFieldHelpReadFullValue', 'View full value'));
    readValue.setAttribute('aria-label', t('advancedFieldHelpReadFullValue', 'View full value'));
    readValue.title = t('advancedFieldHelpReadFullValue', 'View full value');
    valueHint.textContent = t('advancedFieldHelpAvailableValueHint',
      'Read-only view of the value available to this panel. NetSuite may not expose the entire stored value.');
    fullValueLabel.textContent = t('advancedFieldHelpFieldValue', 'Field value');
    fullTextLabel.textContent = t('advancedFieldHelpText', 'Text');
    for (const entry of entries) setRedwoodButtonLabel(entry.button, t(entry.key, entry.fallback));
    if (readerMounted) renderReader();
    if (currentTargetUrl && /^[1-9]\d*$/.test(availableValue.trim())) {
      renderTargetLink(availableValue);
    }
    scheduleMeasurement();
  };
  let currentTargetUrl: string | undefined;
  const renderTargetLink = (val: string) => {
    const excerptVal = fieldHelpExcerpt(val, 140) || t('advancedFieldHelpEmpty', '(empty)');
    const link = doc.createElement('a');
    link.className = 'nsp-afh__link';
    link.href = `${currentTargetUrl}${currentTargetUrl!.includes('?') ? '&' : '?'}id=${encodeURIComponent(val.trim())}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.title = t('advancedFieldHelpOpenTargetRecord', 'Open target record');
    link.textContent = excerptVal + ' ';
    const icon = createSvgIcon(doc, 'external-link', { size: 12 });
    link.append(icon);
    nodes.valueNode.replaceChildren(link);
  };
  const update = (value: string, text: string, hasOptions: boolean, targetUrl?: string, hasAudit?: boolean, hasScripts?: boolean) => {
    if (signal.aborted) return;
    const changed = value !== availableValue || text !== availableText;
    availableValue = value;
    availableText = text;
    currentTargetUrl = targetUrl;
    if (changed) renderedOverflow = false;
    const excerptVal = fieldHelpExcerpt(value, 140) || t('advancedFieldHelpEmpty', '(empty)');
    if (currentTargetUrl && /^[1-9]\d*$/.test(value.trim())) {
      renderTargetLink(value);
    } else {
      nodes.valueNode.textContent = excerptVal;
    }
    nodes.textNode.textContent = fieldHelpExcerpt(text, 140) || t('advancedFieldHelpEmpty', '(empty)');
    nodes.textNode.parentElement!.hidden = !hasDistinctDisplayText();
    contentRequiresReader = [value, text].some((item) => item.length > 140 || item.split('\n').length > 3);
    for (const entry of entries) {
      if (entry.id === 'options') entry.available = hasOptions;
      if (entry.id === 'audit') entry.available = Boolean(hasAudit);
      if (entry.id === 'scripts') entry.available = Boolean(hasScripts);
    }
    reconcileAvailability();
    renderTabs();
    if (readerMounted) renderReader();
    scheduleMeasurement();
  };
  renderTabs();
  refreshLocale();
  return { refreshLocale, update };
}
