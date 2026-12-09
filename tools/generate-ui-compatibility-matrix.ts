import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { moduleMetadata } from '../src/composition/module-metadata.generated';
import {
  moduleParityLedger,
  type ModuleParityLedgerEntry,
} from '../src/core/registry/module-parity-ledger';
import type {
  NetSuiteUiCapability,
  NetSuiteUiSupportStatus,
  SupportedNetSuiteUiMode,
} from '../src/core/netsuite/ui-support';

const MODES = ['classic', 'redwood', 'next'] as const satisfies readonly SupportedNetSuiteUiMode[];
const OUTPUT_PATH = resolve('docs', 'uat', 'ui-compatibility-matrix.md');

interface SourceContract {
  capabilities: NetSuiteUiCapability[];
  id: string;
  path: string;
  riskLevel: string;
  support: Record<SupportedNetSuiteUiMode, NetSuiteUiSupportStatus>;
}

function collectManifestPaths(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) return collectManifestPaths(path);
    return entry.name === 'module.manifest.ts' ? [path] : [];
  });
}

function parseQuotedValues(source: string): string[] {
  return Array.from(source.matchAll(/['"]([^'"]+)['"]/g), (match) => match[1]!);
}

function parseSourceContract(path: string): SourceContract {
  const source = readFileSync(path, 'utf8');
  const id = source.match(/\bid\s*:\s*['"]([^'"]+)['"]/)?.[1] ?? dirname(path).split(/[\\/]/).at(-1);
  const riskLevel = source.match(/\briskLevel\s*:\s*['"]([^'"]+)['"]/)?.[1];
  const supportBlock = source.match(/\buiSupport\s*:\s*\{([\s\S]*?)\}/)?.[1];
  const capabilityBlock = source.match(/\brequiredUiCapabilities\s*:\s*\[([\s\S]*?)\]/)?.[1];
  if (!id || !riskLevel || !supportBlock || capabilityBlock === undefined) {
    throw new Error(`Incomplete UI compatibility contract in ${path}.`);
  }

  const support = Object.fromEntries(MODES.map((mode) => {
    const status = supportBlock.match(new RegExp(`\\b${mode}\\s*:\\s*['\"]([^'\"]+)['\"]`))?.[1];
    if (!status) throw new Error(`Missing ${mode} support in ${path}.`);
    return [mode, status];
  })) as Record<SupportedNetSuiteUiMode, NetSuiteUiSupportStatus>;

  return {
    capabilities: parseQuotedValues(capabilityBlock) as NetSuiteUiCapability[],
    id,
    path: relative(process.cwd(), path).replaceAll('\\', '/'),
    riskLevel,
    support,
  };
}

function escapeCell(value: string): string {
  return value.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function countStatuses(contracts: readonly SourceContract[], mode: SupportedNetSuiteUiMode): string {
  const counts = new Map<NetSuiteUiSupportStatus, number>();
  for (const contract of contracts) {
    const status = contract.support[mode];
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([status, count]) => `${status}: ${count}`)
    .join('; ');
}

function declaredUatGaps(contract: SourceContract, ledgerEntry?: ModuleParityLedgerEntry): string {
  if (ledgerEntry?.requiredUat) return ledgerEntry.requiredUat;
  const pendingModes = MODES.filter((mode) => contract.support[mode] === 'needs-uat');
  return pendingModes.length ? `${pendingModes.join(', ')} fixture/live UAT` : 'none declared';
}

export function buildUiCompatibilityMatrixMarkdown(): string {
  const manifestPaths = collectManifestPaths(resolve('src', 'modules')).sort();
  const contracts = manifestPaths.map(parseSourceContract).sort((a, b) => a.id.localeCompare(b.id));
  const ledgerById = new Map(Object.entries(moduleParityLedger) as [string, ModuleParityLedgerEntry][]);
  const definitionsById = new Map(moduleMetadata.map((definition) => [definition.manifest.id, definition]));
  const isRegistered = (id: string): boolean => definitionsById.get(id)?.status !== 'absorbed';
  const registeredCount = contracts.filter((contract) => isRegistered(contract.id)).length;
  const ids = new Set(contracts.map((contract) => contract.id));
  if (ids.size !== contracts.length || definitionsById.size !== moduleMetadata.length) {
    throw new Error('Duplicate manifest or module definition IDs.');
  }
  if (ids.size !== definitionsById.size || [...ids].some((id) => !definitionsById.has(id))) {
    throw new Error('Manifest sources and module definitions disagree. Run npm run modules:check.');
  }

  for (const contract of contracts) {
    const registered = isRegistered(contract.id);
    const ledgerEntry = ledgerById.get(contract.id);
    if (ledgerEntry && registered !== (ledgerEntry.catalogState === 'registered')) {
      throw new Error(`${contract.id} catalog state diverges from its parity ledger.`);
    }
    if (!registered && !ledgerEntry) throw new Error(`${contract.id} is absorbed without a parity ledger entry.`);
  }
  for (const id of ledgerById.keys()) {
    if (!ids.has(id)) throw new Error(`${id} parity ledger entry has no manifest.`);
  }

  const lines = [
    '# NetSuite UI compatibility matrix',
    '',
    'This file is generated from every checked-in module manifest, the module definition metadata projection, and the module parity ledger. Counts are derived, not release constants.',
    'Run `npm run uat:ui-matrix` to regenerate it and `npm run uat:ui-matrix:check` to detect drift.',
    '',
    `- Manifest sources: ${contracts.length}`,
    `- Registered catalog features: ${registeredCount}`,
    `- Classified non-catalog sources: ${contracts.length - registeredCount}`,
    `- Classic statuses: ${countStatuses(contracts, 'classic')}`,
    `- Redwood statuses: ${countStatuses(contracts, 'redwood')}`,
    `- Next statuses: ${countStatuses(contracts, 'next')}`,
    '',
    '`needs-uat` is intentionally not treated as verified support. `hidden-by-owner` means a canonical feature owns the behavior while authenticated parity evidence remains pending. `retired` is used only when the parity ledger authorizes retirement.',
    'These are manifest declarations, including inherited `supported` values, not an execution-evidence matrix. This generator does not inspect qualification reports; `none declared` never means all required evidence exists. See `docs/PLATFORM_QUALIFICATION.md` for promotion requirements.',
    '',
    '| Feature | Catalog state | Canonical owner | Risk | Capabilities | Classic | Redwood | Next | Declared UAT/parity gaps | Manifest |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];

  for (const contract of contracts) {
    const ledgerEntry = ledgerById.get(contract.id);
    const catalogState = isRegistered(contract.id) ? 'registered' : ledgerEntry!.catalogState;
    const ownerId = ledgerEntry?.ownerId ?? contract.id;
    lines.push(`| ${[
      contract.id,
      catalogState,
      ownerId,
      contract.riskLevel,
      contract.capabilities.join(', ') || 'shell-agnostic',
      contract.support.classic,
      contract.support.redwood,
      contract.support.next,
      declaredUatGaps(contract, ledgerEntry),
      contract.path,
    ].map((value) => escapeCell(value)).join(' | ')} |`);
  }

  return `${lines.join('\n')}\n`;
}

const expected = buildUiCompatibilityMatrixMarkdown();
if (process.argv.includes('--check')) {
  if (!existsSync(OUTPUT_PATH) || readFileSync(OUTPUT_PATH, 'utf8') !== expected) {
    throw new Error(`${OUTPUT_PATH} is stale. Run npm run uat:ui-matrix.`);
  }
  console.log(`UI compatibility matrix is current (${moduleMetadata.length} manifests).`);
} else {
  writeFileSync(OUTPUT_PATH, expected, 'utf8');
  console.log(`Wrote ${OUTPUT_PATH} (${moduleMetadata.length} manifests).`);
}
