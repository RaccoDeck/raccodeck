#!/usr/bin/env node
import { buildP1BrowserDomCollectorSource } from './p1-browser-dom-evidence.mjs';

const args = new Set(process.argv.slice(2));
if (args.has('--help')) {
  console.log('Usage: node tools/print-p1-browser-dom-collector.mjs [--json]');
  console.log('Prints a read-only DevTools expression for P1 Advanced PDF reload evidence.');
  process.exit(0);
}
for (const arg of args) {
  if (arg !== '--json') throw new Error(`Unsupported argument: ${arg}.`);
}

const source = buildP1BrowserDomCollectorSource();
if (args.has('--json')) {
  console.log(JSON.stringify({
    schemaVersion: 1,
    kind: 'p1-browser-read-only-dom-collector',
    source,
    limitations: [
      'Console error and warning counts require operator observation.',
      'Native Preview submissions cannot be counted without instrumenting the page.',
      'Host-page refresh and interactivity require operator observation.',
    ],
  }, null, 2));
} else {
  console.log(source);
}
