export type UploadResult = {
  state: 'blocked' | 'cancelled' | 'partial' | 'delegated-unverified' | 'failed' | 'complete';
  delegatedCount: number;
  totalCount: number;
  message: string;
};

export interface UploadRequest {
  document: Document;
  pageUrl: string;
  folderId: string;
  files: readonly File[];
  signal: AbortSignal;
  isCurrent: () => boolean;
  onProgress?: (current: number, total: number) => void;
}

export type FileCabinetUploadProvider = (request: UploadRequest) => Promise<UploadResult>;

interface UploadSession {
  active: boolean;
  listeners: Set<(available: boolean) => void>;
  provider?: FileCabinetUploadProvider;
}

const sessions = new WeakMap<Document, UploadSession>();

function getSession(document: Document): UploadSession {
  const existing = sessions.get(document);
  if (existing) return existing;
  const created: UploadSession = { active: false, listeners: new Set() };
  sessions.set(document, created);
  return created;
}

function blocked(totalCount: number, message: string): UploadResult {
  return { state: 'blocked', delegatedCount: 0, totalCount, message };
}

export function registerFileCabinetUploadProvider(
  document: Document,
  provider: FileCabinetUploadProvider,
): () => void {
  const session = getSession(document);
  if (session.provider) throw new Error('A File Cabinet upload provider is already active.');
  session.provider = provider;
  for (const listener of session.listeners) listener(true);
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    if (session.provider !== provider) return;
    session.provider = undefined;
    for (const listener of session.listeners) listener(false);
    if (session.listeners.size === 0 && !session.active) sessions.delete(document);
  };
}

export function subscribeFileCabinetUpload(
  document: Document,
  listener: (available: boolean) => void,
): () => void {
  const session = getSession(document);
  session.listeners.add(listener);
  listener(Boolean(session.provider));
  return () => {
    session.listeners.delete(listener);
    if (session.listeners.size === 0 && !session.provider && !session.active) sessions.delete(document);
  };
}

export async function requestFileCabinetUpload(request: UploadRequest): Promise<UploadResult> {
  const totalCount = request.files.length;
  const session = getSession(request.document);
  if (request.signal.aborted) {
    return { state: 'cancelled', delegatedCount: 0, totalCount, message: 'Upload cancelled.' };
  }
  if (!request.isCurrent()) {
    return blocked(totalCount, 'The File Cabinet view changed before upload could begin.');
  }
  const provider = session.provider;
  if (!provider) {
    return blocked(totalCount, 'Enable Filing Cabinet Upload in Options to upload files.');
  }
  if (session.active) {
    return blocked(totalCount, 'An upload batch is already in progress.');
  }

  session.active = true;
  try {
    if (request.signal.aborted) {
      return { state: 'cancelled', delegatedCount: 0, totalCount, message: 'Upload cancelled.' };
    }
    if (!request.isCurrent() || session.provider !== provider) {
      return blocked(totalCount, 'The File Cabinet upload provider or view changed before dispatch.');
    }
    return await provider(request);
  } catch (error) {
    if (request.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
      return { state: 'cancelled', delegatedCount: 0, totalCount, message: 'Upload cancelled.' };
    }
    return {
      state: 'failed',
      delegatedCount: 0,
      totalCount,
      message: error instanceof Error ? error.message : 'The upload could not be delegated.',
    };
  } finally {
    session.active = false;
    if (session.listeners.size === 0 && !session.provider) sessions.delete(request.document);
  }
}
