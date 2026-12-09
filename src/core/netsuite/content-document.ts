import { resolveNetSuiteUiAdapter } from './ui-adapter';

/** Resolves the adapter-selected content document, including embedded Classic UI. */
export function getNetSuiteContentDocument(root: ParentNode): Document {
  return resolveNetSuiteUiAdapter(root).contentDocument;
}
