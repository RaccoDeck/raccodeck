import { describe, expect, it } from 'vitest';
import { BUILD_MATRIX, verifyContentScripts } from '../tools/verify-build-matrix.mjs';

function manifest(spec) {
  const help = ['/help/helpcenter/*', '/suiteanswers/*'].map(path => spec.hostPattern.replace(/\/\*$/, path));
  return { content_scripts: [
    { matches: [spec.hostPattern], exclude_matches: help, js: ['content-scripts/content.js'], all_frames: true, run_at: 'document_start' },
    { matches: [...help, 'https://docs.oracle.com/en/cloud/saas/netsuite/*'], js: ['content-scripts/help.js'], all_frames: true, run_at: 'document_idle' },
  ] };
}
describe('isolated Help content entry', () => {
  it.each(BUILD_MATRIX)('keeps the $browser/$profile help and business surfaces disjoint', spec => {
    const value = manifest(spec), issues = [];
    value.content_scripts.reverse();
    verifyContentScripts(value, spec, 'fixture', issues);
    expect(issues).toEqual([]);
  });
  it.each([
    value => value.content_scripts[1].matches.push('https://docs.oracle.com/*'),
    value => { value.content_scripts[1].world = 'MAIN'; },
    value => { value.content_scripts[1].match_about_blank = true; },
    value => { delete value.content_scripts[0].exclude_matches; },
    value => value.content_scripts[1].js.push('content-scripts/content.js'),
    value => value.content_scripts.push(value.content_scripts[1]),
  ])('rejects privilege overlap or scope expansion', mutate => {
    const value = manifest(BUILD_MATRIX[0]), issues = []; mutate(value);
    verifyContentScripts(value, BUILD_MATRIX[0], 'fixture', issues);
    expect(issues.length).toBeGreaterThan(0);
  });
});
