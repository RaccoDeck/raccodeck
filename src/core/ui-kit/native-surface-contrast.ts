type Rgb = readonly [number, number, number];
function opaqueRgb(value: string): Rgb | undefined {
  const hex = value.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i);
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map(part => part + part).join('') : hex[1];
    return [0, 2, 4].map(index => parseInt(digits.slice(index, index + 2), 16)) as unknown as Rgb;
  }
  const match = value.trim().match(/^rgba?\(([^)]+)\)$/i);
  if (!match) return undefined;
  const parts = match[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length !== 3 && parts.length !== 4) return undefined;
  const channels = parts.map((part, index) => part.endsWith('%') ? Number(part.slice(0, -1)) * (index === 3 ? .01 : 2.55) : Number(part));
  if (channels.some((channel, index) => !Number.isFinite(channel) || channel < 0 || channel > (index === 3 ? 1 : 255)) || (channels[3] !== undefined && channels[3] !== 1)) return undefined;
  return channels.slice(0, 3) as unknown as Rgb;
}
const linear = (channel: number) => { const c = channel / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; };
const encoded = (channel: number) => Math.round(255 * (channel <= .0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - .055));
const luminance = (rgb: Rgb) => .2126 * linear(rgb[0]) + .7152 * linear(rgb[1]) + .0722 * linear(rgb[2]);
const ratio = (a: number, b: number) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
export function nativeContrastRatio(foreground: string, background: string): number | undefined {
  const f = opaqueRgb(foreground), b = opaqueRgb(background);
  return f && b ? ratio(luminance(f), luminance(b)) : undefined;
}
/** Current token foreground and measured opaque paint only; never a palette/canvas guess. */
export function correctNativeSurfaceContrast(foreground: string, background: string, minimum = 4.5): string | undefined {
  const f = opaqueRgb(foreground), b = opaqueRgb(background);
  if (!f || !b || !Number.isFinite(minimum) || minimum < 1) return undefined;
  const lf = luminance(f), lb = luminance(b);
  if (ratio(lf, lb) >= minimum) return foreground;
  const options: Array<{ t: number; color: string }> = [];
  for (const destination of [0, 1]) {
    if (ratio(destination, lb) < minimum) continue;
    const target = destination === 0 ? (lb + .05) / minimum - .05 : minimum * (lb + .05) - .05;
    const start = Math.max(0, Math.min(1, (target - lf) / (destination - lf)));
    const colorAt = (t: number) => 'rgb(' + f.map(channel => encoded(linear(channel) * (1 - t) + destination * t)).join(', ') + ')';
    let low = start, high = 1;
    // Quantization can lose the analytic margin. Solve again against rounded RGB.
    if (nativeContrastRatio(colorAt(low), background)! < minimum) {
      for (let i = 0; i < 32; i++) { const mid = (low + high) / 2; if (nativeContrastRatio(colorAt(mid), background)! >= minimum) high = mid; else low = mid; }
      low = high;
    }
    const color = colorAt(low);
    if (nativeContrastRatio(color, background)! >= minimum) options.push({ t: low, color });
  }
  return options.sort((a, b) => a.t - b.t)[0]?.color;
}
