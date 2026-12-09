#!/usr/bin/env node
import {
  buildP1ChromeReloadConsoleHelperSource,
  P1_CHROME_RELOAD_HELPER_GLOBAL,
} from './p1-chrome-reload-console-helper.mjs';

const args = new Set(process.argv.slice(2));
if (args.has('--help')) {
  console.log('Usage: node tools/print-p1-chrome-reload-console-helper.mjs [--json]');
  console.log('Prints a persistent DevTools helper for the four Chrome P1 reload checkpoints.');
  process.exit(0);
}
for (const arg of args) {
  if (arg !== '--json') throw new Error(`Unsupported argument: ${arg}.`);
}

const source = buildP1ChromeReloadConsoleHelperSource();
if (args.has('--json')) {
  console.log(JSON.stringify({
    schemaVersion: 1,
    kind: 'p1-chrome-reload-console-helper',
    globalName: P1_CHROME_RELOAD_HELPER_GLOBAL,
    phases: ['preReload', 'postReload', 'commandCenterOpen', 'afterEscape'],
    source,
  }, null, 2));
} else {
  console.log(source);
}
