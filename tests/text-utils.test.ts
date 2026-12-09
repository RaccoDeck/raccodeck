import { describe, expect, it } from 'vitest';
import {
  escapeCsv,
  escapeMarkdown,
  normalizeMultilineText,
  normalizeText,
  normalizeTextEllipsized,
} from '../src/core/utils/text';

describe('text utilities', () => {
  it('normalizes whitespace without changing meaningful characters', () => {
    expect(normalizeText('  Alpha\n\tBeta  ')).toBe('Alpha Beta');
  });

  it('escapes Markdown table delimiters and line breaks', () => {
    expect(escapeMarkdown('one|two\r\nthree')).toBe('one\\|two three');
  });

  it('quotes CSV values only when required', () => {
    expect(escapeCsv('plain')).toBe('plain');
    expect(escapeCsv('a,"b"')).toBe('"a,""b"""');
  });

  it('uses explicit contracts for ellipsized and multiline text', () => {
    expect(normalizeTextEllipsized('  Alpha   Beta  ', 8)).toBe('Alpha...');
    expect(normalizeMultilineText('  A\r\nB  ')).toBe('A\nB');
  });
});
