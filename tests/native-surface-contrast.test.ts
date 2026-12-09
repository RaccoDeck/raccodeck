import { describe, expect, it } from 'vitest';
import { correctNativeSurfaceContrast, nativeContrastRatio } from '../src/core/ui-kit/native-surface-contrast';
describe('measured opaque native surface contrast', () => {
  it('uses the independently known white/black and equal-color ratios', () => {
    expect(nativeContrastRatio('#fff', '#000')).toBe(21);
    expect(nativeContrastRatio('rgb(128, 128, 128)', '#808080')).toBe(1);
    expect(correctNativeSurfaceContrast('#000', '#fff')).toBe('#000');
  });
  it.each(['#000000', '#ffffff', '#182430', '#808080', '#00688c', '#abcdef'])('corrects a measured low ratio on %s after channel rounding', background => {
    const result = correctNativeSurfaceContrast(background, background)!;
    expect(nativeContrastRatio(result, background)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['rgba(0,0,0,.5)', 'transparent', 'var(--unknown)', 'canvas', 'linear-gradient(red,blue)'])('rejects unknown or nonopaque paint %s', value => {
    expect(correctNativeSurfaceContrast('#fff', value)).toBeUndefined();
    expect(nativeContrastRatio(value, '#000')).toBeUndefined();
  });
});
