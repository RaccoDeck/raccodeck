import { defineLifecycle } from '../../platform/contracts';
import type { FeatureContext } from '../../core/feature-contract';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { registerDocumentSearchShortcut } from '../../core/dom/search-shortcuts';

export interface PreferenceFieldMatch {
  label: string;
  tabName: string;
  tabElement: HTMLElement | null;
  fieldElement: HTMLElement;
  inputElement: HTMLElement | null;
  fieldType: string;
  helpText?: string;
}

const ROOT_ATTR = 'data-nsp-preferences-finder';
const HIGHLIGHT_CLASS = 'nsp-preference-target-highlight';

export function isUserPreferencesUrl(urlLike = location.href): boolean {
  try {
    const pathname = new URL(urlLike).pathname.toLowerCase();
    return pathname.endsWith('/userprefs.nl') || pathname === '/app/center/userprefs.nl';
  } catch {
    return false;
  }
}

export function findPreferenceTabHost(doc: Document = document): HTMLElement | null {
  const commonLabels = ['general', 'appearance', 'transactions', 'analytics', 'activities', 'alerts', 'custom'];
  const candidates = Array.from(doc.querySelectorAll<HTMLElement>('nav, div, td, tr, ul, table, form'));

  for (const candidate of candidates) {
    const controls = Array.from(candidate.querySelectorAll<HTMLElement>('a, button, [role="tab"], span.tab'));
    const matched = controls.filter((c) => {
      const text = (c.textContent ?? '').trim().toLowerCase();
      return commonLabels.some((l) => text.includes(l));
    });
    if (matched.length >= 2 && controls.length <= 30) {
      return candidate;
    }
  }
  return doc.querySelector<HTMLElement>('.uir-preferences-tabs, #preferences_pane, form#preferences_form, main') ?? null;
}

export function collectPreferenceFields(doc: Document = document): PreferenceFieldMatch[] {
  const matches: PreferenceFieldMatch[] = [];
  const tabElements = Array.from(doc.querySelectorAll<HTMLElement>(
    '.uir-preferences-tabs a, .uir-preferences-tabs button, [role="tab"], .uir-tabs a, div[id*="tab"] a'
  ));

  // Build map of tab name -> tab element
  const tabs: Array<{ name: string; element: HTMLElement; targetId?: string }> = [];
  for (const tab of tabElements) {
    const name = (tab.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!name || name.length > 30) continue;
    const href = tab.getAttribute('href') ?? '';
    const targetId = href.startsWith('#') ? href.slice(1) : undefined;
    tabs.push({ name, element: tab, targetId });
  }

  // Scan all form fields on the page
  const fieldContainers = Array.from(doc.querySelectorAll<HTMLElement>(
    '.uir-field, .uir-field-wrapper, tr[id*="row"], td.uir-field, div.uir-field, fieldset, .preference-row'
  ));

  // Fallback to labels or inputs if specific containers are absent
  const rows = fieldContainers.length > 0
    ? fieldContainers
    : Array.from(doc.querySelectorAll<HTMLElement>('label, .smallgraytext, span[id*="fs_lbl"]'))
        .map((el) => (el.closest('tr, div, td') as HTMLElement | null) ?? el);

  const seenElements = new Set<HTMLElement>();

  for (const container of rows) {
    if (seenElements.has(container)) continue;
    seenElements.add(container);

    // Extract label
    const labelEl = container.querySelector<HTMLElement>('label, .uir-field-label, .smallgraytext, span.label, span[id$="_fs_lbl"]') ?? container;
    const labelText = (labelEl.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!labelText || labelText.length < 2 || labelText.length > 100) continue;

    // Detect input element
    const inputEl = container.querySelector<HTMLElement>('input, select, textarea');
    let fieldType = 'Setting';
    if (inputEl instanceof HTMLInputElement) {
      fieldType = inputEl.type === 'checkbox' ? 'Checkbox' : inputEl.type === 'radio' ? 'Radio' : 'Input';
    } else if (inputEl instanceof HTMLSelectElement) {
      fieldType = 'Dropdown';
    } else if (inputEl instanceof HTMLTextAreaElement) {
      fieldType = 'Textarea';
    }

    // Determine associated tab
    let parentTabName = 'General';
    let parentTabEl: HTMLElement | null = null;

    // Check if within a section with matching ID
    for (const tab of tabs) {
      if (tab.targetId) {
        const pane = doc.getElementById(tab.targetId);
        if (pane && (pane === container || pane.contains(container))) {
          parentTabName = tab.name;
          parentTabEl = tab.element;
          break;
        }
      }
      const sectionAncestor = container.closest(`[id*="${tab.name.toLowerCase()}"], [data-tab*="${tab.name.toLowerCase()}"]`);
      if (sectionAncestor) {
        parentTabName = tab.name;
        parentTabEl = tab.element;
        break;
      }
    }

    if (!parentTabEl && tabs.length > 0) {
      parentTabName = tabs[0].name;
      parentTabEl = tabs[0].element;
    }

    // Help text if any
    const helpEl = container.querySelector<HTMLElement>('.uir-field-help, a[href*="help"], span[id*="help"]');
    const helpText = helpEl ? (helpEl.getAttribute('title') ?? helpEl.textContent ?? '').trim() : undefined;

    matches.push({
      label: labelText,
      tabName: parentTabName,
      tabElement: parentTabEl,
      fieldElement: container,
      inputElement: inputEl,
      fieldType,
      helpText,
    });
  }

  return matches;
}

export function injectSetPreferencesFinder(doc: Document = document): { dispose: () => void } | null {
  if (!isUserPreferencesUrl(doc.location?.href ?? '')) return null;

  // Prevent duplicate injection
  if (doc.querySelector(`[${ROOT_ATTR}="1"]`)) return null;

  const tabHost = findPreferenceTabHost(doc);
  if (!tabHost || !tabHost.parentNode) return null;

  const root = doc.createElement('div');
  root.setAttribute(ROOT_ATTR, '1');
  root.className = 'nsp-preferences-finder-bar';

  // Inject Styles
  const style = doc.createElement('style');
  style.setAttribute('data-nsp-styles', 'set-preferences-finder');
  style.textContent = `
    .nsp-preferences-finder-bar {
      margin: 12px 0 16px 0;
      font-family: var(--oj-core-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
      position: relative;
      box-sizing: border-box;
      max-width: 640px;
    }
    .nsp-preferences-finder-input-wrapper {
      display: flex;
      align-items: center;
      background: #ffffff;
      border: 1px solid #d1d5db;
      border-radius: 6px;
      padding: 6px 10px;
      box-shadow: 0 1px 2px rgba(0,0,0,0.05);
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .nsp-preferences-finder-input-wrapper:focus-within {
      border-color: #0b57d0;
      box-shadow: 0 0 0 3px rgba(11, 87, 208, 0.15);
    }
    .nsp-preferences-finder-icon {
      color: #6b7280;
      margin-right: 8px;
      display: flex;
      align-items: center;
    }
    .nsp-preferences-finder-input {
      flex: 1 1 auto;
      border: none;
      outline: none;
      background: transparent;
      font-size: 13px;
      color: #111827;
      min-width: 0;
    }
    .nsp-preferences-finder-input::placeholder {
      color: #9ca3af;
    }
    .nsp-preferences-finder-clear {
      border: none;
      background: transparent;
      color: #9ca3af;
      cursor: pointer;
      padding: 2px;
      display: none;
      align-items: center;
      border-radius: 4px;
    }
    .nsp-preferences-finder-clear:hover {
      color: #4b5563;
      background: #f3f4f6;
    }
    .nsp-preferences-finder-dropdown {
      position: absolute;
      top: 100%;
      left: 0;
      right: 0;
      margin-top: 4px;
      background: #ffffff;
      border: 1px solid #e5e7eb;
      border-radius: 6px;
      box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05);
      max-height: 320px;
      overflow-y: auto;
      z-index: 90;
      display: none;
    }
    .nsp-preferences-finder-item {
      padding: 8px 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
      border-bottom: 1px solid #f3f4f6;
      font-size: 13px;
    }
    .nsp-preferences-finder-item:last-child {
      border-bottom: none;
    }
    .nsp-preferences-finder-item:hover, .nsp-preferences-finder-item.active {
      background: #f8fafc;
    }
    .nsp-preferences-finder-item-label {
      color: #1e293b;
      font-weight: 500;
    }
    .nsp-preferences-finder-item-label mark {
      background: #fef08a;
      color: inherit;
      border-radius: 2px;
      padding: 0 2px;
    }
    .nsp-preferences-finder-item-tab {
      display: inline-block;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 6px;
      background: #e0f2fe;
      color: #0369a1;
      border-radius: 4px;
      margin-left: 8px;
    }
    .nsp-preferences-finder-empty {
      padding: 12px;
      font-size: 12px;
      color: #64748b;
      text-align: center;
    }
    .${HIGHLIGHT_CLASS} {
      outline: 2px solid #0b57d0;
      outline-offset: 3px;
      background-color: rgba(11, 87, 208, 0.08);
      transition: background-color 0.8s ease, outline-color 0.8s ease;
    }
  `;
  doc.head.append(style);

  // Input wrapper
  const wrapper = doc.createElement('div');
  wrapper.className = 'nsp-preferences-finder-input-wrapper';

  const iconContainer = doc.createElement('span');
  iconContainer.className = 'nsp-preferences-finder-icon';
  iconContainer.append(createSvgIcon(doc, 'search', { size: 16 }));

  const input = doc.createElement('input');
  input.type = 'text';
  input.className = 'nsp-preferences-finder-input';
  input.placeholder = 'Search native preferences across all tabs (press "/" to focus)...';
  input.setAttribute('aria-label', 'Search preferences');

  const clearBtn = doc.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'nsp-preferences-finder-clear';
  clearBtn.setAttribute('aria-label', 'Clear search');
  clearBtn.append(createSvgIcon(doc, 'close', { size: 14 }));

  wrapper.append(iconContainer, input, clearBtn);

  // Dropdown list
  const dropdown = doc.createElement('div');
  dropdown.className = 'nsp-preferences-finder-dropdown';

  root.append(wrapper, dropdown);
  tabHost.parentNode.insertBefore(root, tabHost);

  let cachedFields: PreferenceFieldMatch[] | null = null;
  let activeIndex = -1;

  function ensureIndex(): PreferenceFieldMatch[] {
    if (!cachedFields) {
      cachedFields = collectPreferenceFields(doc);
    }
    return cachedFields;
  }

  function renderResults(query: string): void {
    const q = query.trim().toLowerCase();
    if (!q) {
      dropdown.style.display = 'none';
      dropdown.replaceChildren();
      clearBtn.style.display = 'none';
      return;
    }

    clearBtn.style.display = 'inline-flex';
    const fields = ensureIndex();
    const matchedFields = fields.filter((f) => {
      return f.label.toLowerCase().includes(q) || (f.helpText && f.helpText.toLowerCase().includes(q));
    });
    const results = matchedFields.slice(0, 15);

    dropdown.replaceChildren();
    activeIndex = -1;

    if (results.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'nsp-preferences-finder-empty';
      empty.textContent = `No preference matching "${query}".`;
      dropdown.append(empty);
    } else {
      const counter = doc.createElement('div');
      counter.className = 'nsp-preferences-finder-count';
      counter.style.cssText = 'padding: 6px 12px; font-size: 11px; color: #64748b; border-bottom: 1px solid #f1f5f9; background: #fafafa; font-weight: 500;';
      counter.textContent = matchedFields.length > 15
        ? `Showing first 15 of ${matchedFields.length} matches`
        : `${matchedFields.length} match${matchedFields.length > 1 ? 'es' : ''} found`;
      dropdown.append(counter);
      results.forEach((match, idx) => {
        const item = doc.createElement('div');
        item.className = 'nsp-preferences-finder-item';
        item.setAttribute('role', 'option');

        const labelSpan = doc.createElement('span');
        labelSpan.className = 'nsp-preferences-finder-item-label';

        // Highlight matching query text
        const lowerLabel = match.label.toLowerCase();
        const startIdx = lowerLabel.indexOf(q);
        if (startIdx >= 0) {
          const before = match.label.slice(0, startIdx);
          const matched = match.label.slice(startIdx, startIdx + q.length);
          const after = match.label.slice(startIdx + q.length);
          labelSpan.append(
            doc.createTextNode(before),
            Object.assign(doc.createElement('mark'), { textContent: matched }),
            doc.createTextNode(after)
          );
        } else {
          labelSpan.textContent = match.label;
        }

        const badge = doc.createElement('span');
        badge.className = 'nsp-preferences-finder-item-tab';
        badge.textContent = match.tabName;

        item.append(labelSpan, badge);

        item.addEventListener('click', () => {
          activateMatch(match);
        });

        dropdown.append(item);
      });
    }

    dropdown.style.display = 'block';
  }

  function activateMatch(match: PreferenceFieldMatch): void {
    dropdown.style.display = 'none';
    input.value = match.label;

    // Switch native tab if present
    if (match.tabElement) {
      match.tabElement.click();
    }

    // Smooth scroll to target field
    setTimeout(() => {
      match.fieldElement.scrollIntoView({ behavior: 'smooth', block: 'center' });

      // Apply temporary Redwood highlight
      match.fieldElement.classList.add(HIGHLIGHT_CLASS);
      setTimeout(() => {
        match.fieldElement.classList.remove(HIGHLIGHT_CLASS);
      }, 2500);

      // Focus input element if available
      if (match.inputElement) {
        match.inputElement.focus();
      }
    }, 50);
  }

  input.addEventListener('input', () => {
    renderResults(input.value);
  });

  input.addEventListener('keydown', (event) => {
    const items = Array.from(dropdown.querySelectorAll<HTMLElement>('.nsp-preferences-finder-item'));
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (items.length > 0) {
        activeIndex = (activeIndex + 1) % items.length;
        items.forEach((it, i) => it.classList.toggle('active', i === activeIndex));
        items[activeIndex]?.scrollIntoView({ block: 'nearest' });
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length > 0) {
        activeIndex = (activeIndex - 1 + items.length) % items.length;
        items.forEach((it, i) => it.classList.toggle('active', i === activeIndex));
        items[activeIndex]?.scrollIntoView({ block: 'nearest' });
      }
    } else if (event.key === 'Enter') {
      if (activeIndex >= 0 && items[activeIndex]) {
        event.preventDefault();
        items[activeIndex].click();
      }
    } else if (event.key === 'Escape') {
      dropdown.style.display = 'none';
    }
  });

  clearBtn.addEventListener('click', () => {
    input.value = '';
    renderResults('');
    input.focus();
  });

  const removeSearchShortcut = registerDocumentSearchShortcut(doc, {
    canFocus: () => root.isConnected,
    focus: () => { input.focus(); input.select(); },
  });

  const onDocClick = (e: MouseEvent) => {
    if (!root.contains(e.target as Node)) {
      dropdown.style.display = 'none';
    }
  };
  doc.addEventListener('click', onDocClick);

  return {
    dispose: () => {
      removeSearchShortcut();
      doc.removeEventListener('click', onDocClick);
      root.remove();
      style.remove();
      cachedFields = null;
    },
  };
}

export default defineLifecycle({
  page(context: FeatureContext) {
    if (!context.uiAdapter?.supports('content-document')) return;
    const doc = context.uiAdapter.contentDocument ?? document;
    const controller = injectSetPreferencesFinder(doc);
    return controller ? () => controller.dispose() : undefined;
  },
});

