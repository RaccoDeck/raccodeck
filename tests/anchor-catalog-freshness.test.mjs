import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  discoverAnchorConsumers,
  isAnchorCatalogFresh,
  readAnchorDefinitions,
} from '../tools/generate-anchor-catalog.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

describe('generated NetSuite anchor catalog', () => {
  it('is fresh relative to the executable registry definitions and discovered consumers', () => {
    expect(isAnchorCatalogFresh(root)).toBe(true);
  });

  it('publishes explicit review ownership and per-variant document targets', () => {
    const definitions = readAnchorDefinitions(root);
    expect(definitions).toHaveLength(14);
    expect(definitions.every((definition) => definition.reviewOwner === 'unassigned')).toBe(true);
    expect(definitions.find((definition) => definition.id === 'record.title')?.variants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'next-title', target: 'host' }),
        expect.objectContaining({ id: 'classic-title', target: 'content' }),
      ]),
    );
  });

  it('links only statically verifiable runtime consumers to registered anchors', () => {
    const definitions = readAnchorDefinitions(root);
    const ids = new Set(definitions.map((definition) => definition.id));
    const consumers = discoverAnchorConsumers(root);

    expect(consumers).toEqual(expect.arrayContaining([
      expect.objectContaining({
        anchorId: 'record.title',
        moduleId: 'record-visual-tagger',
        ownerId: 'record-visual-tagger',
      }),
    ]));
    for (const consumer of consumers) {
      expect(ids.has(consumer.anchorId)).toBe(true);
      const sourceLine = readFileSync(resolve(root, consumer.sourcePath), 'utf8').split(/\r?\n/)[consumer.line - 1];
      expect(sourceLine).toContain('createNetSuitePlacementLease');
    }
  });
});
