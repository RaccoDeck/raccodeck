import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import type { NetSuiteFieldReference } from '../../core/netsuite/dom-fields';
import { collectNetSuiteFieldIdentityAnchors } from '../../core/netsuite/field-identity-anchors';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { createDataTable } from '../../core/ui-kit/data-table';
import { prefersReducedMotion } from '../../core/ui-kit/motion';
import { openWorkbench } from '../../core/ui-kit/workbench';

const HIGHLIGHT_ATTR = 'data-nsp-field-highlight';

export type FieldHighlightProfileId = 'review' | 'warning' | 'success' | 'contrast';

export interface FieldHighlightProfile {
  backgroundColor: string;
  boxShadow: string;
  id: FieldHighlightProfileId;
  label: string;
  outline: string;
}

export const FIELD_HIGHLIGHT_PROFILES: readonly FieldHighlightProfile[] = [
  {
    backgroundColor: 'rgba(250, 204, 21, 0.24)',
    boxShadow: '0 0 0 2px rgba(234, 179, 8, 0.45)',
    id: 'review',
    label: 'Review yellow',
    outline: '1px solid rgba(202, 138, 4, 0.65)',
  },
  {
    backgroundColor: 'rgba(251, 113, 133, 0.18)',
    boxShadow: '0 0 0 2px rgba(225, 29, 72, 0.38)',
    id: 'warning',
    label: 'Warning rose',
    outline: '1px solid rgba(190, 18, 60, 0.6)',
  },
  {
    backgroundColor: 'rgba(45, 212, 191, 0.18)',
    boxShadow: '0 0 0 2px rgba(13, 148, 136, 0.34)',
    id: 'success',
    label: 'Validation teal',
    outline: '1px solid rgba(15, 118, 110, 0.58)',
  },
  {
    backgroundColor: '#fff',
    boxShadow: '0 0 0 3px #111827',
    id: 'contrast',
    label: 'High contrast',
    outline: '2px solid #f59e0b',
  },
];

interface StoredStyle {
  hadStyleAttribute: boolean;
  properties: Map<string, { value: string; priority: string; applied: string; appliedPriority: string }>;
  marker: string | null;
  owner?: object;
}

const previousStyles = new Map<HTMLElement, StoredStyle>();
const panelCleanups = new Map<HTMLElement, () => void>();

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

export function findFieldHighlightMatches(query: string, root: ParentNode = document): NetSuiteFieldReference[] {
  const normalized = normalize(query);
  if (!normalized) return [];

  return collectNetSuiteFieldIdentityAnchors(resolveNetSuiteUiAdapter(root)).items.filter((field) =>
    [field.id, field.label, field.value].join(' ').toLowerCase().includes(normalized),
  );
}

export function getFieldHighlightProfile(profileId: unknown): FieldHighlightProfile {
  return FIELD_HIGHLIGHT_PROFILES.find((profile) => profile.id === profileId) ?? FIELD_HIGHLIGHT_PROFILES[0];
}

export function clearFieldHighlights(root: ParentNode = document): void {
  for (const [element, previous] of previousStyles) {
    if (root === element.ownerDocument || (root as Node).contains(element)) releaseFieldHighlight(element, previous);
  }
}

function releaseFieldHighlight(element: HTMLElement, previous: StoredStyle): void {
  const hadStyleAttributeAtRelease = element.hasAttribute('style');
  let ownsAppliedStyles = element.getAttribute(HIGHLIGHT_ATTR) === '1';
  for (const [property, baseline] of previous.properties) {
    if (element.style.getPropertyValue(property) !== baseline.applied || element.style.getPropertyPriority(property) !== baseline.appliedPriority) {
      ownsAppliedStyles = false;
      continue;
    }
    if (baseline.value) element.style.setProperty(property, baseline.value, baseline.priority);
    else element.style.removeProperty(property);
  }
  if (!previous.hadStyleAttribute && ownsAppliedStyles) {
    if (element.getAttribute('style') === '') element.removeAttribute('style');
  } else if (hadStyleAttributeAtRelease && !element.hasAttribute('style')) {
    // Some CSSOM implementations remove the attribute with the last owned
    // declaration. Retain a preexisting attribute or concurrent empty-style
    // evidence rather than broadening our cleanup ownership.
    element.setAttribute('style', '');
  }
  if (element.getAttribute(HIGHLIGHT_ATTR) === '1') {
    if (previous.marker === null) element.removeAttribute(HIGHLIGHT_ATTR);
    else element.setAttribute(HIGHLIGHT_ATTR, previous.marker);
  }
  previousStyles.delete(element);
}

function releaseOwnedHighlights(owner: object): void {
  for (const [element, previous] of previousStyles) {
    if (previous.owner === owner) releaseFieldHighlight(element, previous);
  }
}

export function applyFieldHighlights(
  fields: readonly NetSuiteFieldReference[],
  profile: FieldHighlightProfile = getFieldHighlightProfile('review'),
  root?: ParentNode,
  owner?: object,
): void {
  if (owner) releaseOwnedHighlights(owner);
  else if (root) clearFieldHighlights(root);
  else if (!fields.length) clearFieldHighlights(document);
  else new Set(fields.map((field) => field.labelElement.ownerDocument)).forEach((doc) => clearFieldHighlights(doc));

  for (const field of fields) {
    for (const element of [field.labelElement, field.valueElement].filter(Boolean) as HTMLElement[]) {
      if (previousStyles.has(element)) continue;
      const previous: StoredStyle = { hadStyleAttribute: element.hasAttribute('style'), properties: new Map(), marker: element.getAttribute(HIGHLIGHT_ATTR), owner };
      element.setAttribute(HIGHLIGHT_ATTR, '1');
      for (const [property, value] of [['background-color', profile.backgroundColor], ['box-shadow', profile.boxShadow], ['outline', profile.outline]]) {
        const baseline = { value: element.style.getPropertyValue(property), priority: element.style.getPropertyPriority(property) };
        element.style.setProperty(property, value, baseline.priority);
        previous.properties.set(property, { ...baseline, applied: element.style.getPropertyValue(property), appliedPriority: element.style.getPropertyPriority(property) });
      }
      previousStyles.set(element, previous);
    }
  }
}

function scrollToField(field: NetSuiteFieldReference): void {
  (field.valueElement ?? field.labelElement).scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block: 'center',
  });
}

function renderFieldHighlightRows(list: HTMLElement, query: string, profile: FieldHighlightProfile, contentRoot: ParentNode, owner: object, current: () => boolean): void {
  if (!current()) return;
  const doc = list.ownerDocument;
  const matches = findFieldHighlightMatches(query, contentRoot);
  applyFieldHighlights(matches, profile, contentRoot, owner);
  list.textContent = '';

  const summary = doc.createElement('p');
  summary.className = 'muted';
  summary.textContent = query.trim()
    ? `${matches.length} visible field(s) matched. Highlights are temporary and do not change NetSuite values.`
    : 'Type a field ID, label, or visible value to highlight matching fields on the page.';
  list.append(summary);

  if (!matches.length) return;

  const copy = doc.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy matches JSON';
  copy.addEventListener('click', () => {
    if (!current()) return;
    const payload = matches.map((field) => ({
      fieldKind: field.fieldKind,
      id: field.id,
      label: field.label,
      uiMode: field.uiMode,
      value: field.value,
    }));
    doc.defaultView?.navigator.clipboard?.writeText(JSON.stringify(payload, null, 2)).catch(() => undefined);
  });
  list.append(copy);

  const { table, body } = createDataTable(['Field ID', 'Label', 'Type', 'Value', 'Action'], {
    caption: 'Highlighted field matches',
    document: doc,
  });
  for (const field of matches) {
    const row = doc.createElement('tr');
    for (const value of [field.id, field.label, field.fieldKind, field.value]) {
      const cell = doc.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    const action = doc.createElement('td');
    const go = doc.createElement('button');
    go.type = 'button';
    go.setAttribute('aria-label', `Go to field ${field.id}`);
    go.textContent = 'Go';
    go.addEventListener('click', () => { if (current()) scrollToField(field); });
    action.append(go);
    row.append(action);
    body.append(row);
  }
  list.append(table);
}

function resolveHighlightProfile(context?: FeatureContext): FieldHighlightProfile {
  return getFieldHighlightProfile(context?.settings?.highlightProfile);
}

export function renderFieldHighlighterPanel(container: HTMLElement, context?: FeatureContext): void {
  panelCleanups.get(container)?.();
  const doc = container.ownerDocument;
  const adapter = context?.uiAdapter ?? resolveNetSuiteUiAdapter(doc);
  const contentDocument = adapter.contentDocument;
  const contentRoot = adapter.contentRoot;
  const owner = {};
  let disposed = false;
  const profile = resolveHighlightProfile(context);
  const root = doc.createElement('div');
  const input = doc.createElement('input');
  input.type = 'search';
  input.setAttribute('aria-label', 'Highlight fields by ID, label, or visible value');
  input.placeholder = 'Highlight fields by ID, label, or visible value...';
  const clear = doc.createElement('button');
  clear.type = 'button';
  clear.textContent = 'Clear highlights';
  const toolbar = doc.createElement('div');
  toolbar.className = 'toolbar';
  const profileLabel = doc.createElement('span');
  profileLabel.className = 'muted';
  profileLabel.textContent = `Profile: ${profile.label}`;
  toolbar.append(input, clear, profileLabel);
  const list = doc.createElement('div');
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    releaseOwnedHighlights(owner);
    input.removeEventListener('input', onInput);
    clear.removeEventListener('click', onClear);
    root.remove();
    if (panelCleanups.get(container) === cleanup) panelCleanups.delete(container);
  };
  const current = () => {
    if (disposed) return false;
    if (!root.isConnected || root.parentElement !== container || context?.scope?.signal.aborted || adapter.contentDocument !== contentDocument) { cleanup(); return false; }
    return true;
  };
  const onInput = () => renderFieldHighlightRows(list, input.value, profile, contentRoot, owner, current);
  const onClear = () => {
    if (!current()) return;
    input.value = '';
    releaseOwnedHighlights(owner);
    renderFieldHighlightRows(list, '', profile, contentRoot, owner, current);
  };
  input.addEventListener('input', onInput);
  clear.addEventListener('click', onClear);
  root.append(toolbar, list);
  container.textContent = '';
  container.append(root);
  panelCleanups.set(container, cleanup);
  context?.scope?.add(cleanup);
  renderFieldHighlightRows(list, '', profile, contentRoot, owner, current);
  input.focus();
}

const entry: FeatureEntry = {
  onDisable() {
    [...panelCleanups.values()].forEach((cleanup) => cleanup());
    [...previousStyles].forEach(([element, previous]) => releaseFieldHighlight(element, previous));
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: 'field-highlighter', context });
  },
  renderPanel(container, context) {
    renderFieldHighlighterPanel(container, context);
  },
};

export default entry;
