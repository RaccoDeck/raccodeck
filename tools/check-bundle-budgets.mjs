import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectBundleMeasurements } from './measure-bundle.mjs';

export function evaluateBundleBudgets(measurements, budgets) {
  const issues = [];
  for (const entry of measurements.entries) {
    const limit = budgets[entry.label];
    if (!Number.isInteger(limit) || limit <= 0) { issues.push(`Missing budget for ${entry.label}.`); continue; }
    if (entry.missing) issues.push(`Required ${entry.label} is missing.`);
    else if (entry.bytes > limit) issues.push(`${entry.label}: ${entry.bytes} > ${limit} bytes (${entry.path}).`);
  }
  for (const label of Object.keys(budgets)) {
    if (!measurements.entries.some((entry) => entry.label === label)) issues.push(`No measurement for ${label}.`);
  }
  return issues;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = JSON.parse(readFileSync('config/platform-bundle-budgets.json', 'utf8'));
  if (config.schemaVersion !== 1) throw new Error('Unsupported bundle budget schema.');
  const directory = process.argv[2] ?? '.output/chrome-mv3';
  const issues = evaluateBundleBudgets(collectBundleMeasurements(directory), config.budgets);
  if (issues.length) { console.error(issues.join('\n')); process.exitCode = 1; }
  else console.log(`Bundle budgets passed: ${directory}`);
}
