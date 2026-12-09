#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createP1ChromeReloadEvidenceTemplate,
  prepareP1ChromeReloadLedgerEntry,
} from './p1-chrome-reload-evidence.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage:');
  console.log('  node tools/prepare-p1-chrome-reload-evidence.mjs --template');
  console.log('  node tools/prepare-p1-chrome-reload-evidence.mjs --input <capture.json>');
  console.log('Validates evidence and prints one ledger entry. It never writes files.');
  process.exit(0);
}
if (args.length === 1 && args[0] === '--template') {
  console.log(JSON.stringify(createP1ChromeReloadEvidenceTemplate(), null, 2));
  process.exit(0);
}
if (args.length !== 2 || args[0] !== '--input') {
  throw new Error('Use --template or --input <capture.json>.');
}
const inputPath = path.resolve(args[1]);
const provenancePath = path.join(root, 'docs', 'uat', 'p1-artifact-provenance.json');
const input = JSON.parse(readFileSync(inputPath, 'utf8'));
const provenance = JSON.parse(readFileSync(provenancePath, 'utf8'));
const entry = prepareP1ChromeReloadLedgerEntry(input, provenance);
console.log(JSON.stringify(entry, null, 2));
