#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createP1FirefoxAdvancedPdfEvidenceTemplate,
  prepareP1FirefoxAdvancedPdfLedgerEntry,
} from './p1-firefox-advanced-pdf-evidence.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage:');
  console.log('  node tools/prepare-p1-firefox-advanced-pdf-evidence.mjs --template');
  console.log('  node tools/prepare-p1-firefox-advanced-pdf-evidence.mjs --input <capture.json>');
  console.log('Validates evidence and prints one ledger entry. It never writes files.');
  process.exit(0);
}
if (args.length === 1 && args[0] === '--template') {
  console.log(JSON.stringify(createP1FirefoxAdvancedPdfEvidenceTemplate(), null, 2));
  process.exit(0);
}
if (args.length !== 2 || args[0] !== '--input') {
  throw new Error('Use --template or --input <capture.json>.');
}
const input = JSON.parse(readFileSync(path.resolve(args[1]), 'utf8'));
const provenance = JSON.parse(readFileSync(
  path.join(root, 'docs', 'uat', 'p1-artifact-provenance.json'),
  'utf8',
));
console.log(JSON.stringify(
  prepareP1FirefoxAdvancedPdfLedgerEntry(input, provenance),
  null,
  2,
));
