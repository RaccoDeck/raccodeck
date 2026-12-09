import type { FeatureEntry } from '../../core/feature-contract';
import { subscribeDomMutations } from '../../core/observer/observer-bus';

const FIELD_ATTR = 'data-nsp-bin-form-organizer-field';
const HEADER_ATTR = 'data-nsp-bin-form-organizer-header';
let unsubscribeMutations: (() => void) | undefined;
let activeContentDocument: Document = document;
let activeUrl = location.href;

interface BinGroup {
  id: string;
  label: string;
  patterns: RegExp[];
}

const groups: BinGroup[] = [
  {
    id: 'identity',
    label: 'Bin identity',
    patterns: [/^binnumber$/, /^externalid$/, /^name$/],
  },
  {
    id: 'location',
    label: 'Location and classification',
    patterns: [/location/, /subsidiary/, /department/, /class/],
  },
  {
    id: 'wms',
    label: 'WMS details',
    patterns: [/wms/, /zone/, /aisle/, /rack/, /shelf/, /custrecord.*bin/],
  },
  {
    id: 'status',
    label: 'Status and notes',
    patterns: [/inactive/, /memo/, /description/, /preferred/],
  },
];

function isBinPage(urlLike: string): boolean {
  try {
    const path = new URL(urlLike).pathname.toLowerCase();
    return [
      '/app/common/inventory/bin.nl',
      '/app/common/inventory/binnumberrecord.nl',
      '/app/common/item/bin.nl',
    ].some((binPath) => path.endsWith(binPath));
  } catch {
    return false;
  }
}

function getFieldName(wrapper: HTMLElement): string {
  const explicit = wrapper.getAttribute('data-field-name') || wrapper.getAttribute('nlapi-field');
  if (explicit) return explicit.toLowerCase();

  const field = wrapper.querySelector<HTMLElement>('[id]');
  return (field?.id || wrapper.id || '').replace(/(_fs|_fs_lbl|_val|_display)$/i, '').toLowerCase();
}

function classifyField(wrapper: HTMLElement): BinGroup | undefined {
  const name = getFieldName(wrapper);
  if (!name) return undefined;
  return groups.find((group) => group.patterns.some((pattern) => pattern.test(name)));
}

function findFieldWrappers(root: ParentNode): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      '[data-field-name], .uir-field-wrapper, tr[id$="_fs"], span[id$="_fs"], div[id$="_fs"]',
    ),
  );
}

function createHeader(group: BinGroup, ownerDocument: Document): HTMLElement {
  const header = ownerDocument.createElement('div');
  header.setAttribute(HEADER_ATTR, group.id);
  header.textContent = group.label;
  header.style.margin = '12px 0 4px';
  header.style.padding = '4px 8px';
  header.style.fontWeight = '600';
  header.style.borderTop = '1px solid #d5dbe3';
  header.style.background = '#f7f9fb';
  return header;
}

export function organizeBinForm(root: ParentNode = document, urlLike = location.href): boolean {
  if (!isBinPage(urlLike)) return false;

  const wrappers = findFieldWrappers(root);

  let changed = false;
  const insertedGroups = new Set<string>();

  for (const wrapper of wrappers) {
    const group = classifyField(wrapper);
    if (!group) continue;

    wrapper.setAttribute(FIELD_ATTR, group.id);
    wrapper.style.scrollMarginTop = '96px';

    if (insertedGroups.has(group.id)) {
      changed = true;
      continue;
    }

    const previous = wrapper.previousElementSibling;
    if (!previous || previous.getAttribute(HEADER_ATTR) !== group.id) {
      wrapper.insertAdjacentElement('beforebegin', createHeader(group, wrapper.ownerDocument));
    }
    insertedGroups.add(group.id);
    changed = true;
  }

  return changed;
}

function refresh(): void {
  organizeBinForm(activeContentDocument, activeUrl);
}

function cleanup(): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;

  activeContentDocument.querySelectorAll<HTMLElement>(`[${HEADER_ATTR}]`).forEach((header) => header.remove());
  activeContentDocument.querySelectorAll<HTMLElement>(`[${FIELD_ATTR}]`).forEach((field) => {
    field.removeAttribute(FIELD_ATTR);
    field.style.scrollMarginTop = '';
  });
}

const entry: FeatureEntry = {
  onEnable(context) {
    cleanup();
    activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    activeUrl = context.url;
    refresh();
    unsubscribeMutations = subscribeDomMutations(
      'bin-form-organizer',
      refresh,
      activeContentDocument.documentElement,
    );
  },
  onDisable() {
    cleanup();
  },
  onPageLoad(context) {
    const nextDocument = context.uiAdapter?.contentDocument ?? document;
    if (nextDocument !== activeContentDocument) {
      cleanup();
      activeContentDocument = nextDocument;
      unsubscribeMutations = subscribeDomMutations(
        'bin-form-organizer',
        refresh,
        activeContentDocument.documentElement,
      );
    }
    activeUrl = context.url;
    refresh();
  },
};

export default entry;
