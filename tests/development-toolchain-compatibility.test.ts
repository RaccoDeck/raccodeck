import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
function consumerRequire(consumer: string) {
  return createRequire(require.resolve(consumer));
}

describe('patched development dependency contracts', () => {
  it('keeps fx-runner shell argument quoting round-trippable as data', () => {
    const shell = consumerRequire('fx-runner')('shell-quote');
    const args = ['fixture', 'space value', 'a\nb', "quote'\"", '$literal;value'];
    expect(shell.parse(shell.quote(args))).toEqual(args);
  });

  it('keeps Firefox profile ZIP writing and reading compatible', () => {
    const AdmZip = consumerRequire('firefox-profile')('adm-zip');
    const zip = new AdmZip();
    zip.addFile('synthetic/prefs.js', Buffer.from('user_pref("fixture", true);'));
    const read = new AdmZip(zip.toBuffer());
    expect(read.getEntries().map((entry: { entryName: string }) => entry.entryName)).toEqual(['synthetic/prefs.js']);
    expect(read.readAsText('synthetic/prefs.js')).toBe('user_pref("fixture", true);');
    expect(() => consumerRequire('web-ext-run')('firefox-profile')).not.toThrow();
  });

  it('keeps the node-notifier CommonJS uuid v4 contract', () => {
    const { v4 } = consumerRequire('node-notifier')('uuid');
    const first = v4();
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(v4()).not.toBe(first);
    expect(() => require('node-notifier')).not.toThrow();
  });

  it('keeps web-ext temporary directory callbacks and cleanup', async () => {
    const tmp = consumerRequire('web-ext-run')('tmp');
    const value = await new Promise<{ name: string; remove: () => void }>((resolve, reject) => {
      tmp.dir({ prefix: 'raccodeck-synthetic-', unsafeCleanup: false }, (error: Error | null, name: string, remove: () => void) => error ? reject(error) : resolve({ name, remove }));
    });
    expect(value.name).toContain('raccodeck-synthetic-');
    expect(() => value.remove()).not.toThrow();
  });
});
