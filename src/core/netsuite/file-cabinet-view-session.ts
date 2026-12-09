import { isNetSuiteHostname } from './hosts';

const FOLDER_PATH = '/app/common/media/mediaitemfolders.nl';
const SIBLING_HOST_ID = 'nsp-file-cabinet-shared-actions';

export interface FileCabinetViewSnapshot {
  document: Document;
  pageUrl: string;
  folderId?: string;
  unavailableReason?: string;
  revision: number;
}

interface ViewSession {
  listeners: Set<(snapshot: FileCabinetViewSnapshot) => void>;
  owner?: symbol;
  revision: number;
  snapshot?: FileCabinetViewSnapshot;
}

export interface FileCabinetViewPublisher {
  update(pageUrl: string, folderId?: string): FileCabinetViewSnapshot;
  dispose(): void;
}

const sessions = new WeakMap<Document, ViewSession>();

function getSession(document: Document): ViewSession {
  const existing = sessions.get(document);
  if (existing) return existing;
  const created: ViewSession = { listeners: new Set(), revision: 0 };
  sessions.set(document, created);
  return created;
}

function normalizeFolderId(value: string | null | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized && /^-?\d{1,20}$/.test(normalized) ? normalized : undefined;
}

function extractDomFolderId(document: Document): string | undefined {
  try {
    const addFileBtn = document.querySelector<HTMLElement>('input#addfile[onclick], button#addfile[onclick]');
    const addMatch = addFileBtn?.getAttribute('onclick')?.match(/[?&]folder=([^&'")]+)/i);
    const fromAdd = normalizeFolderId(addMatch?.[1]);
    if (fromAdd) return fromAdd;

    const hdrLink = document.querySelector<HTMLAnchorElement>('#medialisthdr_t > a:last-child, .uir-list-name a, .uir-page-title a');
    const hdrMatch = hdrLink?.getAttribute('href')?.match(/[?&](?:folder|id)=([^&'")]+)/i);
    const fromHdr = normalizeFolderId(hdrMatch?.[1]);
    if (fromHdr) return fromHdr;

    const input = document.querySelector<HTMLInputElement>('input[name="folder"], input#selectedfolder, input#folder');
    const fromInput = normalizeFolderId(input?.value);
    if (fromInput) return fromInput;
  } catch {
    // Protected document fallback
  }
  return undefined;
}

function nativeSnapshot(
  document: Document,
  pageUrl: string,
  revision: number,
): FileCabinetViewSnapshot {
  try {
    const url = new URL(pageUrl);
    const rawFolder = url.searchParams.get('folder');
    const folderId = rawFolder === null
      ? (extractDomFolderId(document) ?? '0')
      : normalizeFolderId(rawFolder);
    if (
      url.protocol !== 'https:'
      || url.username
      || url.password
      || url.port
      || !isNetSuiteHostname(url.hostname)
      || url.pathname.toLowerCase() !== FOLDER_PATH
      || url.searchParams.getAll('folder').length > 1
      || !folderId
    ) {
      return { document, pageUrl, revision, unavailableReason: 'The current File Cabinet folder is unavailable.' };
    }
    return { document, pageUrl: url.href, folderId, revision };
  } catch {
    return { document, pageUrl, revision, unavailableReason: 'The current File Cabinet URL is unavailable.' };
  }
}

function ownedSnapshot(
  document: Document,
  pageUrl: string,
  folderId: string | undefined,
  revision: number,
): FileCabinetViewSnapshot {
  const parsed = nativeSnapshot(document, pageUrl, revision);
  if (parsed.unavailableReason) return parsed;
  const normalized = normalizeFolderId(folderId ?? parsed.folderId);
  if (!normalized) {
    return { ...parsed, folderId: undefined, unavailableReason: 'The selected File Cabinet folder is unavailable.' };
  }
  return { document, pageUrl: parsed.pageUrl, folderId: normalized, revision };
}

function notify(session: ViewSession, snapshot: FileCabinetViewSnapshot): void {
  for (const listener of session.listeners) listener(snapshot);
}

export function createFileCabinetViewPublisher(
  document: Document,
  pageUrl: string,
  folderId?: string,
): FileCabinetViewPublisher {
  const session = getSession(document);
  const owner = Symbol('file-cabinet-view');
  session.owner = owner;
  session.snapshot = ownedSnapshot(document, pageUrl, folderId, ++session.revision);
  notify(session, session.snapshot);
  let disposed = false;
  return {
    update(nextPageUrl, nextFolderId) {
      if (disposed || session.owner !== owner) {
        return nativeSnapshot(document, nextPageUrl, session.revision);
      }
      session.snapshot = ownedSnapshot(document, nextPageUrl, nextFolderId, ++session.revision);
      notify(session, session.snapshot);
      return session.snapshot;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (session.owner !== owner) return;
      session.owner = undefined;
      session.snapshot = undefined;
      const fallback = nativeSnapshot(document, pageUrl, ++session.revision);
      notify(session, fallback);
      if (session.listeners.size === 0) sessions.delete(document);
    },
  };
}

export function readFileCabinetView(
  document: Document,
  pageUrl: string,
): FileCabinetViewSnapshot {
  const session = getSession(document);
  if (session.snapshot) return session.snapshot;
  try {
    const href = document.location?.href;
    if (href && href !== 'about:blank') return nativeSnapshot(document, href, session.revision);
  } catch {
    // A protected Document cannot provide fresh route evidence.
  }
  return {
    document,
    pageUrl,
    revision: session.revision,
    unavailableReason: 'The current File Cabinet URL is not observable.',
  };
}

export function subscribeFileCabinetView(
  document: Document,
  listener: (snapshot: FileCabinetViewSnapshot) => void,
  pageUrl = document.location?.href ?? '',
): () => void {
  const session = getSession(document);
  session.listeners.add(listener);
  listener(session.snapshot ?? nativeSnapshot(document, pageUrl, session.revision));
  return () => {
    session.listeners.delete(listener);
    if (session.listeners.size === 0 && !session.owner) sessions.delete(document);
  };
}

function positionSiblingHost(document: Document, host: HTMLElement): void {
  const root = document.body ?? document.documentElement;
  if (!root) return;

  // 1. In NetSuite Classic or Redwood, anchor immediately after the page title block inside #body
  const pageTitle = root.querySelector('.uir-page-title, [data-widget="PageTitle"]');
  if (pageTitle && pageTitle !== host) {
    if (pageTitle.nextElementSibling !== host) {
      pageTitle.after(host);
    }
    return;
  }

  // 2. Anchor before the native action bar / footer form if present
  const footerForm = root.querySelector(
    'form.uir-mediaitems-footer, form[name="footer_actions_form"], .uir-control-bar',
  );
  if (footerForm && footerForm !== host) {
    if (footerForm.previousElementSibling !== host) {
      footerForm.before(host);
    }
    return;
  }

  // 3. Anchor before the top-level container of #div__body (supports test fixtures & bare body layouts)
  const bodyAnchor = root.querySelector(
    '#div__body, form#main_form, form[name="main_form"], form#body_actions, form.uir-mediaitems-body',
  );
  if (bodyAnchor) {
    let topLevel: HTMLElement = bodyAnchor as HTMLElement;
    while (topLevel.parentElement && topLevel.parentElement !== root) {
      topLevel = topLevel.parentElement;
    }
    if (topLevel.parentElement === root && topLevel !== host) {
      if (topLevel.previousElementSibling !== host) {
        topLevel.before(host);
      }
      return;
    }
  }

  // 4. Fallback for legacy fixtures: anchor after div__header
  const header = document.getElementById('div__header');
  if (header?.parentElement === root && header !== host) {
    if (header.nextElementSibling !== host) {
      header.after(host);
    }
    return;
  }

  // 5. Last resort fallback: append to root, NEVER prepend (which puts it above the NetSuite logo)
  if (host.parentElement !== root) {
    root.appendChild(host);
  }
}

export function getFileCabinetSiblingHost(document: Document): HTMLElement {
  const existing = document.getElementById(SIBLING_HOST_ID);
  if (existing) {
    positionSiblingHost(document, existing);
    return existing;
  }
  const host = document.createElement('div');
  host.id = SIBLING_HOST_ID;
  host.dataset.nspFileCabinetSharedActions = 'true';
  host.className = 'nsp-file-cabinet-shared-actions';
  Object.assign(host.style, {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    flexWrap: 'wrap',
    padding: '6px 20px',
    boxSizing: 'border-box',
    width: '100%',
    clear: 'both',
    backgroundColor: '#f8f8f7',
    borderBottom: '1px solid #e5e5e5',
  });

  positionSiblingHost(document, host);
  return host;
}

export function releaseFileCabinetSiblingHost(document: Document): void {
  const host = document.getElementById(SIBLING_HOST_ID);
  if (host?.childElementCount === 0) host.remove();
}
