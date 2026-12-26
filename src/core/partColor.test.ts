import { expect, it } from 'vitest';
import { PART_COLOR } from './costSplit';

/** #rrggbb → OKLab：两个颜色在这里离得越远，人眼看着差得越多 */
function oklab(hex: string): number[] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

it('any two colours of the input breakdown are easy to tell apart', () => {
  const all = Object.entries(PART_COLOR);
  const close = all.flatMap(([a, x], i) => all.slice(i + 1).map(([b, y]) => {
    const q = oklab(y);
    return { pair: `${a} / ${b}`, d: Math.hypot(...oklab(x).map((v, k) => v - q[k])) * 100 };
  })).filter((x) => x.d < 17);
  expect(close).toEqual([]);
});
