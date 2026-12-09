import { describe, expect, it } from 'vitest';
import { evaluateBundleBudgets } from '../tools/check-bundle-budgets.mjs';
describe('blocking bundle budgets', () => {
  const budgets = { background: 100, 'content script': 10 };
  const report = { entries: [{ label: 'background', path: 'background.js', bytes: 90, missing: false }, { label: 'content script', path: 'content.js', bytes: 9, missing: false }] };
  it('accepts measured bundles within limits', () => { expect(evaluateBundleBudgets(report, budgets)).toEqual([]); });
  it('rejects growth and incomplete measurements', () => {
    expect(evaluateBundleBudgets({ entries: [{ ...report.entries[0], bytes: 110 }] }, budgets)).toHaveLength(2);
    expect(evaluateBundleBudgets({ entries: [{ ...report.entries[0], missing: true }, report.entries[1]] }, budgets)).toHaveLength(1);
  });
});
