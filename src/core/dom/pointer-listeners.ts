export type PointerDocumentListener = (event: MouseEvent) => void;

/** Installs one capture-phase mouse listener pair, replacing a prior document. */
export function installPointerDocumentListeners(
  targetDocument: Document,
  currentDocument: Document | undefined,
  onMouseMove: PointerDocumentListener,
  onMouseUp: PointerDocumentListener,
): Document {
  if (currentDocument === targetDocument) return currentDocument;
  if (currentDocument) {
    currentDocument.removeEventListener('mousemove', onMouseMove, true);
    currentDocument.removeEventListener('mouseup', onMouseUp, true);
  }
  targetDocument.addEventListener('mousemove', onMouseMove, true);
  targetDocument.addEventListener('mouseup', onMouseUp, true);
  return targetDocument;
}

/** Removes the capture-phase mouse listener pair and clears its owner reference. */
export function removePointerDocumentListeners(
  currentDocument: Document | undefined,
  onMouseMove: PointerDocumentListener,
  onMouseUp: PointerDocumentListener,
): undefined {
  currentDocument?.removeEventListener('mousemove', onMouseMove, true);
  currentDocument?.removeEventListener('mouseup', onMouseUp, true);
  return undefined;
}
