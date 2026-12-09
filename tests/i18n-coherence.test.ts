import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { featureRegistry } from '../src/core/feature-registry';

const mocks = vi.hoisted(() => ({
  getMessage: vi.fn(),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    i18n: {
      getMessage: mocks.getMessage,
    },
  },
}));

import { t } from '../src/ui/i18n';

function loadMessages(locale: 'en' | 'fr'): Record<string, { message?: string }> {
  return JSON.parse(readFileSync(join('public', '_locales', locale, 'messages.json'), 'utf8'));
}

describe('i18n coherence', () => {
  it.each(['en', 'fr'] as const)('uses only native browser message-key characters in %s', locale => {
    // Chrome rejects the complete extension when even one key contains a hyphen.
    expect(Object.keys(loadMessages(locale)).filter(key => !/^[A-Za-z0-9_]+$/.test(key))).toEqual([]);
  });

  it.each(['en', 'fr'] as const)('has no case-insensitive message-key collisions in %s', locale => {
    const keys = Object.keys(loadMessages(locale)).map(key => key.toLowerCase());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('keeps English and French locale keys in parity', () => {
    const enKeys = Object.keys(loadMessages('en')).sort();
    const frKeys = Object.keys(loadMessages('fr')).sort();

    expect(frKeys).toEqual(enKeys);
  });

  it('declares locale entries for every feature name and description key', () => {
    const en = loadMessages('en');
    const fr = loadMessages('fr');

    for (const feature of featureRegistry) {
      for (const key of [feature.nameKey, feature.descriptionKey]) {
        expect(en[key]?.message, `${feature.id} missing en.${key}`).toBeTruthy();
        expect(fr[key]?.message, `${feature.id} missing fr.${key}`).toBeTruthy();
      }
    }
  });

  it('uses fallback text when browser i18n returns empty or throws', () => {
    mocks.getMessage.mockReturnValueOnce('');
    expect(t('missingKey', 'Fallback text')).toBe('Fallback text');

    mocks.getMessage.mockImplementationOnce(() => {
      throw new Error('i18n unavailable');
    });
    expect(t('brokenKey', 'Safe fallback')).toBe('Safe fallback');

    mocks.getMessage.mockReturnValueOnce('Translated');
    expect(t('translatedKey', 'Fallback text')).toBe('Translated');
  });
});
