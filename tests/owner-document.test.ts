import { describe, expect, it } from 'vitest';
import { getOwnerDocument } from '../src/core/dom/document';

describe('getOwnerDocument', () => {
  it('returns a document root unchanged', () => {
    const root = { nodeType: 9 } as Document;
    const fallback = {} as Document;

    expect(getOwnerDocument(root, fallback)).toBe(root);
  });

  it('uses the root owner document before the fallback document', () => {
    const ownerDocument = {} as Document;
    const root = { nodeType: 1, ownerDocument } as unknown as ParentNode;
    const fallback = {} as Document;

    expect(getOwnerDocument(root, fallback)).toBe(ownerDocument);
  });
});
