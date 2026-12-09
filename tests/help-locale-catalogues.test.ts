import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { createHelpLocaleCataloguePlugin } from '../modules/esm-content-runtime';

describe('standalone Help locale budget', () => {
  it('keeps only Help messages in the two exact locale files', async () => {
    const plugin = createHelpLocaleCataloguePlugin(process.cwd());
    const transform = plugin.transform;
    if (typeof transform !== 'function') throw new Error('Expected transform function');
    const messages = { helpCenterSearchLabel: { message: 'Find' }, businessOperation: { message: 'Unused' } };
    for (const locale of ['en', 'fr']) {
      const result = await transform.call({} as never, JSON.stringify(messages), resolve(`public/_locales/${locale}/messages.json`));
      expect(result).toEqual({ code: JSON.stringify({ helpCenterSearchLabel: { message: 'Find' } }), map: null });
    }
    expect(await transform.call({} as never, 'not json', resolve('src/example.ts'))).toBeUndefined();
  });
});
