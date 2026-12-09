const sheets = new WeakMap<Document, Map<string, CSSStyleSheet>>();

/** Share parsed CSS within one document, never across iframe realms. */
export function applySharedShadowStyles(root: ShadowRoot, css: string): void {
  const doc = root.ownerDocument;
  const Sheet = doc.defaultView?.CSSStyleSheet;
  if (Sheet && 'adoptedStyleSheets' in root) {
    try {
      let documentSheets = sheets.get(doc);
      if (!documentSheets) { documentSheets = new Map(); sheets.set(doc, documentSheets); }
      let sheet = documentSheets.get(css);
      if (!sheet) {
        sheet = new Sheet();
        sheet.replaceSync(css);
        documentSheets.set(css, sheet);
      }
      if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      return;
    } catch {
      // Restricted contexts retain an isolated style element, never global CSS.
    }
  }
  const style = doc.createElement('style');
  style.textContent = css;
  root.append(style);
}
