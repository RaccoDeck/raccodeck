import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const NO_OPERATIONAL_CONFIRMATION_SOURCES = [
  join('src', 'core', 'messaging', 'session-browser-actions.ts'),
  join('src', 'modules', 'session-browser-studio', 'background-actions.ts'),
  join('src', 'modules', 'session-browser-studio', 'module.entry.ts'),
  join('src', 'modules', 'saved-search-exporter', 'module.entry.ts'),
  join('src', 'modules', 'saved-search-native-actions', 'module.entry.ts'),
  join('src', 'modules', 'saved-search-native-actions', 'native-action-executor.ts'),
  join('src', 'core', 'write', 'native-file-upload.ts'),
  join('src', 'core', 'write', 'file-write-audit.ts'),
  join('src', 'modules', 'suitelet-context-panel', 'module.entry.ts'),
] as const;

describe('P0 operational confirmation contract', () => {
  it.each(NO_OPERATIONAL_CONFIRMATION_SOURCES)(
    '%s has no confirmation phrase in active payloads, audits, or UI',
    (path) => {
      const source = readFileSync(path, 'utf8');
      expect(source).not.toContain('confirmationPhrase');
      expect(source).not.toMatch(/\b(?:SESSION REFRESH|SESSION RECOVER|MEETING MODE|EXPORT SETTINGS|IMPORT SETTINGS|SAVE SEARCH)\b/);
    },
  );

  it('does not expose legacy Power/God modes through active entry points', () => {
    const activeRuntime = [
      join('entrypoints', 'background.ts'),
      join('entrypoints', 'content.ts'),
      join('src', 'ui', 'components', 'OptionsApp.tsx'),
      join('src', 'ui', 'components', 'PopupApp.tsx'),
    ].map((path) => readFileSync(path, 'utf8')).join('\n');

    expect(activeRuntime).not.toMatch(/power-mode-(?:banner|indicator)/);
    expect(activeRuntime).not.toMatch(/\bGod Mode\b/);
  });

  it.each(['en', 'fr'])('keeps %s user-facing locale values free of Power/God mode labels', (locale) => {
    const messages = JSON.parse(
      readFileSync(join('public', '_locales', locale, 'messages.json'), 'utf8'),
    ) as Record<string, { message?: string }>;
    const values = Object.values(messages).map((entry) => entry.message ?? '').join('\n');

    expect(values).not.toMatch(/\b(?:Power|God) Mode\b/i);
  });
});
