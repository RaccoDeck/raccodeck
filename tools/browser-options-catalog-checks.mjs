// Packaged Options checks, called only by the disposable-profile smoke driver.
import assert from 'node:assert/strict';

export async function assertOptionsCatalogOrder(harness, language, messages) {
  const snapshot = await harness.evaluate(() => ({
    total: Number(document.querySelector('.nsp-metric strong')?.textContent),
    groups: Array.from(document.querySelectorAll('[data-feature-group]'), (group) => ({
      id: group.getAttribute('data-feature-group'),
      title: group.querySelector('h2')?.textContent.trim(),
      rows: Array.from(group.querySelectorAll('.nsp-feature-row'), (row) => ({
        id: row.getAttribute('data-testid'),
        name: row.querySelector('.nsp-feature-name strong')?.textContent.trim(),
      })),
    })),
  }));
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
  const assertSorted = (names) => assert.deepEqual(names, [...names].sort(collator.compare));
  assert(snapshot.total > 0 && snapshot.groups.length > 1, 'Catalogue did not render.');
  assert(snapshot.groups.every((group) => Boolean(group.title) && group.rows.length > 0
    && group.rows.every((row) => Boolean(row.id && row.name))), 'Catalogue labels must not be empty.');
  assert.equal(snapshot.groups[0].id, 'core-surfaces', 'Core surfaces group must be pinned first.');
  assertSorted(snapshot.groups.slice(1).map((group) => group.title));
  for (const group of snapshot.groups) assertSorted(group.rows.map((row) => row.name));
  const ids = snapshot.groups.flatMap((group) => group.rows.map((row) => row.id));
  assert.equal(ids.length, snapshot.total, 'Unfiltered catalogue lost an active feature.');
  assert.equal(new Set(ids).size, ids.length, 'Catalogue duplicated a feature.');
  const rows = snapshot.groups.flatMap((group) => group.rows);
  for (const [id, nameKey] of [
    ['color-theme', 'featureColorThemeName'],
    ['field-id-overlay', 'featureFieldIdOverlayName'],
    ['search-result-exporter', 'featureSearchResultExporterName'],
  ]) {
    assert(messages[nameKey]?.message, `Missing packaged ${language} label for ${id}.`);
    assert.equal(rows.find((row) => row.id === `options-feature-${id}`)?.name, messages[nameKey].message,
      `Feature name must use the packaged ${language} dictionary, not the browser locale.`);
  }
  assert(snapshot.groups.find((group) => group.id === 'navigation')?.rows
    .some((row) => row.id === 'options-feature-tab-grouping'), 'Tab Grouping belongs to navigation.');
  assert(snapshot.groups.find((group) => group.id === 'file-cabinet')?.rows
    .some((row) => row.id === 'options-feature-file-cabinet-explorer'), 'File Cabinet tools stay together.');
  return snapshot.groups.flatMap((group) => group.rows.map((row) => row.id));
}
