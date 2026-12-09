import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildFeatureGuides } from '../src/core/feature-guides';
import { featureRegistry } from '../src/core/feature-registry';
import { bundledGuideScreenshots } from '../src/core/guide-screenshots';

describe('guide screenshot evidence', () => {
  it('declares only packaged PHI-free screenshot assets that exist', () => {
    expect(bundledGuideScreenshots.length).toBeGreaterThan(0);

    const seen = new Set<string>();
    for (const screenshot of bundledGuideScreenshots) {
      expect(seen.has(screenshot.fileName), screenshot.fileName).toBe(false);
      seen.add(screenshot.fileName);
      expect(screenshot.fileName, screenshot.fileName).toMatch(/^[a-z0-9-]+-redacted\.svg$/);
      expect(screenshot.alt, screenshot.fileName).toMatch(/Sanitized|redacted|no NetSuite record data/i);
      expect(screenshot.title, screenshot.fileName).toBeTruthy();
      expect(existsSync(`public/guide/screenshots/${screenshot.fileName}`), screenshot.fileName).toBe(true);
    }
  });

  it('keeps the packaged screenshot manifest exhaustive', () => {
    const manifestFiles = bundledGuideScreenshots.map((screenshot) => screenshot.fileName).sort();
    const packagedFiles = readdirSync(join('public', 'guide', 'screenshots'))
      .filter((fileName) => fileName.endsWith('.svg'))
      .sort();

    expect(manifestFiles).toEqual(packagedFiles);
  });

  it('generates predictable redacted screenshot slots for every feature guide', () => {
    for (const guide of buildFeatureGuides(featureRegistry)) {
      for (const slot of guide.screenshotSlots) {
        expect(slot.fileName, guide.featureId).toMatch(new RegExp(`^${guide.featureId.replace(/[^a-z0-9-]/gi, '-').toLowerCase()}-`));
        expect(slot.fileName, guide.featureId).toMatch(/-redacted\.png$/);
        expect(slot.description, guide.featureId).toMatch(/Redact|redact|business data|sensitive|account/i);
      }
    }
  });
});
