import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { moduleCatalog } from '../src/composition/module-catalog';
import { fingerprintPaths } from './qualification-fingerprint.mjs';
import { buildReviewCoverage, renderReviewCoverage } from './standardization-review';

const root = realpathSync(process.cwd());
const reportPath = 'docs/STANDARDIZATION_COVERAGE.md';
function publicPathExists(path: string): boolean {
  const target = resolve(root, path);
  if (!existsSync(target)) return false;
  const resolved = relative(root, realpathSync(target));
  if (isAbsolute(resolved) || resolved === '..' || resolved.startsWith(`..${sep}`)) throw new Error('Review input escapes the project.');
  return true;
}
const index = JSON.parse(readFileSync('config/standardization-reviews.json', 'utf8'));
const rows = buildReviewCoverage(moduleCatalog, index, {
  exists: publicPathExists,
  fingerprint: (paths) => fingerprintPaths(root, paths),
});
const output = renderReviewCoverage(rows);
if (process.argv.includes('--write')) writeFileSync(reportPath, output);
if (process.argv.includes('--check') && (!existsSync(reportPath) || readFileSync(reportPath, 'utf8').replaceAll('\r\n', '\n') !== output)) {
  throw new Error('Standardization coverage is stale. Run npm run standardization:report.');
}
console.log(`${rows.length} active features tracked from canonical definitions; ${rows.filter((row) => row.paused).length} paused. No completion inferred.`);
