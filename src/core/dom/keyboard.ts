export function getDeepActiveElement(doc: Document = document): Element | null {
  let current = doc.activeElement;
  while (current && current.shadowRoot && current.shadowRoot.activeElement) {
    current = current.shadowRoot.activeElement;
  }
  return current;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target) return false;

  const tag = (target as any).tagName;
  if (typeof tag === 'string') {
    const upperTag = tag.toUpperCase();
    if (upperTag === 'INPUT' || upperTag === 'TEXTAREA' || upperTag === 'SELECT') {
      return true;
    }
  }

  if ((target as any).isContentEditable) {
    return true;
  }

  if (typeof (target as any).closest === 'function') {
    if ((target as any).closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) {
      return true;
    }
    const editable = (target as any).closest('[contenteditable]');
    if (editable && editable.isContentEditable) {
      return true;
    }
  }

  return false;
}

export function matchesPlainShortcut(event: KeyboardEvent, key: string): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  
  if (document.getElementById('nsp-command-center')) {
    return false;
  }
  
  const active = getDeepActiveElement();
  const pathTarget = event.composedPath()[0];
  const eventTarget = pathTarget instanceof Element ? pathTarget : (event.target instanceof Element ? event.target : null);

  // Reject when either the focused element or the event target is editable, so a
  // keystroke typed into a field never triggers a plain shortcut even if the
  // field is not the document's activeElement.
  if (isEditableTarget(active) || isEditableTarget(eventTarget)) return false;

  return event.key.toLowerCase() === key.trim().toLowerCase();
}
