#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createP1ChromeNativeLifecycleEvidenceTemplate,
  prepareP1ChromeNativeLifecycleLedgerEntries,
} from './p1-chrome-native-lifecycle-evidence.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage:');
  console.log('  node tools/prepare-p1-chrome-native-lifecycle-evidence.mjs --template');
  console.log('  node tools/prepare-p1-chrome-native-lifecycle-evidence.mjs --input <session.json>');
  console.log('Validates the scenarioIds selected in one Chrome session and prints only those ledger entries.');
  process.exit(0);
}
if (args.length === 1 && args[0] === '--template') {
  console.log(JSON.stringify(createP1ChromeNativeLifecycleEvidenceTemplate(), null, 2));
  process.exit(0);
}
if (args.length !== 2 || args[0] !== '--input') {
  throw new Error('Use --template or --input <session.json>.');
}
const input = JSON.parse(readFileSync(path.resolve(args[1]), 'utf8'));
const provenance = JSON.parse(readFileSync(
  path.join(root, 'docs', 'uat', 'p1-artifact-provenance.json'),
  'utf8',
));
console.log(JSON.stringify(
  prepareP1ChromeNativeLifecycleLedgerEntries(input, provenance),
  null,
  2,
));
