import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const METRICS = ['lines', 'branches', 'functions', 'statements'];

function readSortedUniqueScope(value, label) {
  if (!Array.isArray(value) || !value.every(
    (entry) => typeof entry === 'string' && entry.length > 0,
  )) {
    throw new Error(`${label} must be an array of non-empty strings.`);
  }

  const sorted = [...new Set(value)].sort();
  if (
    sorted.length !== value.length
    || sorted.some((entry, index) => entry !== value[index])
  ) {
    throw new Error(`${label} must be sorted and unique.`);
  }
  return sorted;
}

export function readCoverageScope(scopePath) {
  const scope = JSON.parse(readFileSync(scopePath, 'utf8'));
  if (scope?.version !== 1) {
    throw new Error(`Unsupported coverage scope: ${scopePath}`);
  }
  return readSortedUniqueScope(scope.include, 'Coverage scope include');
}

export function readCoveragePercentages(summaryPath) {
  const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
  if (!summary?.total) {
    throw new Error(`Coverage summary has no total: ${summaryPath}`);
  }

  return Object.fromEntries(METRICS.map((metric) => {
    const percentage = Number(summary.total[metric]?.pct);
    if (!Number.isFinite(percentage)) {
      throw new Error(`Coverage summary has no numeric total.${metric}.pct`);
    }
    return [metric, percentage];
  }));
}

export function readCoverageBaseline(baselinePath) {
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  if (baseline?.version !== 1 || !baseline.thresholds) {
    throw new Error(`Unsupported coverage baseline: ${baselinePath}`);
  }

  for (const metric of METRICS) {
    if (!Number.isFinite(Number(baseline.thresholds[metric]))) {
      throw new Error(`Coverage baseline has no numeric thresholds.${metric}`);
    }
  }
  baseline.scope = readSortedUniqueScope(baseline.scope, 'Coverage baseline scope');
  return baseline;
}

export function compareCoverageScope(actualScope, baselineScope) {
  if (
    actualScope.length === baselineScope.length
    && actualScope.every((entry, index) => entry === baselineScope[index])
  ) {
    return [];
  }
  return [
    'Coverage scope drift detected.',
    `Shared scope: [${actualScope.join(', ')}]`,
    `Baseline scope: [${baselineScope.join(', ')}]`,
  ];
}

export function compareCoverage(actual, thresholds) {
  return METRICS.flatMap((metric) => {
    const actualValue = Number(actual[metric]);
    const threshold = Number(thresholds[metric]);
    return actualValue + Number.EPSILON < threshold
      ? [`${metric}: ${actualValue}% < ${threshold}%`]
      : [];
  });
}

export function writeCoverageBaseline(baselinePath, current, scope = []) {
  const baseline = {
    version: 1,
    scope,
    thresholds: Object.fromEntries(
      METRICS.map((metric) => [metric, Math.floor(Number(current[metric]) * 100) / 100]),
    ),
  };
  writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`, 'utf8');
  return baseline;
}

export function main(argv = process.argv.slice(2)) {
  const update = argv.includes('--update');
  const positional = argv.filter((argument) => argument !== '--update');
  const summaryPath = resolve(positional[0] ?? 'coverage/unit/coverage-summary.json');
  const baselinePath = resolve(positional[1] ?? 'config/coverage-baseline.json');
  const scopePath = resolve(positional[2] ?? 'config/coverage-scope.json');
  const current = readCoveragePercentages(summaryPath);
  const sharedScope = readCoverageScope(scopePath);

  if (update) {
    const baseline = writeCoverageBaseline(baselinePath, current, sharedScope);
    console.log(`Updated coverage baseline: ${JSON.stringify(baseline.thresholds)}`);
    return;
  }

  const baseline = readCoverageBaseline(baselinePath);
  const failures = [
    ...compareCoverageScope(sharedScope, baseline.scope),
    ...compareCoverage(current, baseline.thresholds),
  ];
  if (failures.length > 0) {
    throw new Error(`Coverage ratchet failed:\n${failures.join('\n')}`);
  }
  console.log(`Coverage ratchet passed: ${JSON.stringify(current)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
