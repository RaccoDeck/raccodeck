/**
 * Resolves the document that owns a feature root without leaking host-frame
 * globals into NetSuite Next's embedded Classic document.
 */
export function getOwnerDocument(root: ParentNode, fallback: Document = document): Document {
  return root.nodeType === 9 ? root as Document : root.ownerDocument ?? fallback;
}

/** Returns a root's owner document without falling back to the host document. */
export function getDocumentForRoot(root: ParentNode): Document | undefined {
  return root.nodeType === 9 ? root as Document : root.ownerDocument ?? undefined;
}

/** Resolves the host document selected by a feature UI adapter. */
export function getFeatureHostDocument(
  context: { uiAdapter?: { hostDocument: Document } },
  fallback: Document = document,
): Document {
  return context.uiAdapter?.hostDocument ?? fallback;
}

/** Resolves the content document selected by a feature UI adapter. */
export function getFeatureContentDocument(
  context: { uiAdapter?: { contentDocument: Document } },
  fallback: Document = document,
): Document {
  return context.uiAdapter?.contentDocument ?? fallback;
}

/**
 * Returns the document explicitly selected for a feature, falling back only to
 * the caller's host document. Callers that support embedded Classic documents
 * must pass that document as `activeDocument`.
 */
export function getActiveDocument(activeDocument: Document | null | undefined, hostDocument: Document = document): Document {
  return activeDocument ?? hostDocument;
}

/** Resolves the window belonging to the explicitly selected feature document. */
export function getActiveWindow<T extends Window>(activeDocument: Document | null | undefined, hostWindow: T): T {
  return (activeDocument?.defaultView ?? hostWindow) as T;
}
