/**
 * 红鸟适配美化遇到背景图：图上盖什么颜色、盖多深，盖完以后字用浅色还是深色。
 * - auto：盖黑，深浅按图的亮度算（quote.ts shadeFor），字用浅色；
 * - none：不盖；
 * - custom：玩家选的颜色和浓度。
 * 后两种字的深浅看盖完以后的图：哪种更看得清就用哪种。
 */
import { contrast, ON_IMAGE_TEXT, SHADE_UNKNOWN, shadeFor } from './quote';

export type Rgb = readonly number[];
export type MaskMode = 'auto' | 'none' | 'custom';
/** 存在设置里的：color 是 #rrggbb，alpha 是 0–100 */
export interface BgMask { mode: MaskMode; color: string; alpha: number }
/** 0.6.92 以前的「背景图调暗」：在自动的基础上多盖或少盖一些 */
export type OldShade = 'lighter' | 'auto' | 'darker' | 'darkest';
const OLD_EXTRA: Record<OldShade, number> = { lighter: -0.15, auto: 0, darker: 0.2, darkest: 0.4 };

/** 图里偏亮、偏暗的部分各是什么颜色 */
export interface ImageTone { hi: Rgb; lo: Rgb }
export const ON_LIGHT_TEXT = '#1d1d1f';
export const MASK_COLORS = ['#000000', '#ffffff', '#f4ecd8'] as const;

export const hexToRgb = (hex: string): number[] => {
  const n = /^#[\da-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const over = (base: Rgb, color: Rgb, a: number): number[] => base.map((v, i) => v * (1 - a) + color[i] * a);

/** 浅色字要在图里最亮的地方看得清，深色字要在最暗的地方看得清：比这两处的对比度。 */
export function lightText(tone: ImageTone, color: Rgb, a: number): boolean {
  return contrast(ON_IMAGE_TEXT, over(tone.hi, color, a)) >= contrast(ON_LIGHT_TEXT, over(tone.lo, color, a));
}

/** 图读不到（从别的网站加载）时当成不深不浅的图 */
const UNKNOWN: ImageTone = { hi: [128, 128, 128], lo: [128, 128, 128] };

export function maskFor(mask: BgMask | undefined, old: OldShade | undefined, tone: ImageTone | null, texts: readonly string[]): { color: number[]; alpha: number; light: boolean } {
  if (!mask || mask.mode === 'auto') {
    const base = tone ? shadeFor(tone.hi, texts) : SHADE_UNKNOWN;
    const extra = mask ? 0 : OLD_EXTRA[old ?? 'auto'] ?? 0;
    return { color: [0, 0, 0], alpha: Math.min(0.9, Math.max(0.15, base + extra)), light: true };
  }
  const color = mask.mode === 'none' ? [0, 0, 0] : hexToRgb(mask.color);
  const alpha = mask.mode === 'none' ? 0 : Math.min(100, Math.max(0, Number(mask.alpha) || 0)) / 100;
  return { color, alpha, light: lightText(tone ?? UNKNOWN, color, alpha) };
}

export const cssMask = (m: { color: Rgb; alpha: number }): string => `rgba(${m.color.join(', ')}, ${Number(m.alpha.toFixed(2))})`;
