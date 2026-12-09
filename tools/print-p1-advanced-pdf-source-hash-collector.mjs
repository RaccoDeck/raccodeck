#!/usr/bin/env node
import { buildP1AdvancedPdfSourceHashCollectorSource } from './p1-advanced-pdf-source-hash.mjs';

const args = process.argv.slice(2);
if (args.length > 0 && !(args.length === 1 && args[0] === '--help')) {
  throw new Error('This command accepts only --help.');
}
if (args[0] === '--help') {
  console.log('Usage: node tools/print-p1-advanced-pdf-source-hash-collector.mjs');
  console.log('Prints a read-only DevTools expression for the selected Advanced PDF source editor.');
  process.exit(0);
}
console.log(buildP1AdvancedPdfSourceHashCollectorSource());
