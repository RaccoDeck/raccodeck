// @vitest-environment node

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const fixturePath = fileURLToPath(new URL('./fixtures/happy-dom-observer-lifetime.mjs', import.meta.url));

it('keeps real happy-dom mutation delivery alive through native garbage collection', () => {
  // A separate process provides native GC without changing the runner's global
  // WeakRef, observer implementation or lifetime of unrelated DOM fixtures.
  const result = spawnSync(process.execPath, ['--expose-gc', fixturePath], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024,
    timeout: 15_000,
    windowsHide: true,
  });

  expect(result.error, 'The isolated observer fixture must finish without a process error.').toBeUndefined();
  expect(result.status, result.stderr || 'The isolated observer fixture must exit successfully.').toBe(0);

  const report = JSON.parse(result.stdout);
  expect(report.baselineDeliveries, 'The original observer must receive the initial style mutation.').toBe(1);
  expect(report.freshDeliveries, 'A fresh observer must receive the final control mutation.').toBe(1);
  expect(report.targetConnected).toBe(true);
  expect(report.observerStillHeld).toBe(true);
  expect(report.callbackStillHeld).toBe(true);
  expect(report.validRecords).toBe(true);
  expect(report.deliveriesAfterGc, 'A live observer must deliver after each of four native GC cycles.').toEqual([1, 1, 1, 1]);
  expect(report.originalDeliveries, 'The original observer must also receive the final control mutation.').toBe(6);
}, 20_000);
