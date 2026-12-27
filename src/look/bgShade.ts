/**
 * 红鸟适配美化遇到背景图：图上盖一层颜色（「背景图遮罩」），聊天区的字换成看得清的那种深浅。
 * 怎么算见 core/bgMask.ts，样式见 look.css「有背景图」。没有背景图时不变。
 * 酒馆的背景图写在 #bg1 的 background-image 上（视频会先转成动图 webp，也能当图片读）。
 */
import { signal } from '@preact/signals';
import { type BgMask, cssMask, type ImageTone, maskFor } from '../core/bgMask';
import { ON_IMAGE_TEXT, quoteChoice, quoteColor, relLum } from '../core/quote';
import { settings } from '../st/st';

/** 酒馆自带的透明、纯黑、纯白「背景」：当成没有背景图。 */
const PLAIN = /(?:^|\/)(?:__transparent\.png|_black\.jpg|_white\.jpg)$/i;

let lastUrl: string | null = null;
let lastTone: ImageTone | null = null;
/** 现在显示的背景图（这段聊天、这张卡单独设的也算）；没有时是 '' */
export const bgImage = signal('');
/** 盖在图上的颜色和字的深浅，「美化」页的预览用 */
export const bgMaskNow = signal<ReturnType<typeof maskFor> | null>(null);

/** 从 url("…") 里取出地址；没有图、酒馆自带的透明和纯色「背景」是 '' */
export function cssImage(css: string): string {
  // 带引号的读到配对的引号为止：文件名里可以有括号（「夜景 (1).jpg」）
  const m = css.match(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/);
  const url = m?.[1] ?? m?.[2] ?? m?.[3] ?? '';
  if (!url) return '';
  let name = url;
  try { name = decodeURIComponent(name); } catch { /* 留原样 */ }
  return PLAIN.test(name.split('?')[0]) ? '' : url;
}

/** 图里偏亮、偏暗的颜色（缩到 32×32，按亮度排第 90%、第 10% 的那一格）；图读不到时 null。 */
function imageTone(url: string): Promise<ImageTone | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = cv.height = 32;
        const g = cv.getContext('2d', { willReadFrequently: true });
        if (!g) return resolve(null);
        g.drawImage(img, 0, 0, 32, 32);
        const d = g.getImageData(0, 0, 32, 32).data;
        const px: number[][] = [];
        for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
        // 不用平均色：一张图大部分暗、中间一块很亮时，平均下来不亮，字落在亮的那块上就看不清。
        // 取偏亮那部分的颜色（按亮度排第 90%）：有一块亮区的图会多盖一些。
        // 实测酒馆自带的背景：夜景、室内暗图 30%（最少盖这么多），白天的风景、教室 40%–55%，纯白图 58%
        px.sort((x, y) => relLum(x) - relLum(y));
        resolve({ hi: px[Math.floor(px.length * 0.9)], lo: px[Math.floor(px.length * 0.1)] });
      } catch { resolve(null); } // 别的网站的图：浏览器不让读像素
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** 换一种遮罩会是什么样（不改设置） */
export function maskPreview(mask: BgMask | undefined = settings().bgMask): ReturnType<typeof maskFor> {
  const q = quoteColor(quoteChoice(settings().quoteColor), 'dark', true);
  return maskFor(mask, settings().bgShade, lastTone, q ? [ON_IMAGE_TEXT, q] : [ON_IMAGE_TEXT]);
}

/** 按现在的图、对白颜色和「背景图遮罩」写 --rbd-mask 和字的深浅（换了对白颜色也要重算：彩色字在亮图上要盖得更深）。 */
export function refreshShade(): void {
  const root = document.documentElement;
  const m = lastUrl ? maskPreview() : null;
  bgMaskNow.value = m;
  root.classList.toggle('rbt-bg-light', !!m && !m.light);
  if (m) root.style.setProperty('--rbd-mask', cssMask(m)); else root.style.removeProperty('--rbd-mask');
}

async function check(): Promise<void> {
  const url = cssImage(document.getElementById('bg1')?.style.backgroundImage ?? '');
  if (url === lastUrl) return;
  lastUrl = url;
  bgImage.value = url;
  document.documentElement.classList.toggle('rbt-has-bg', !!url);
  lastTone = null;
  refreshShade();
  if (!url) return;
  const tone = await imageTone(url);
  if (url !== lastUrl) return; // 算的时候又换了图
  lastTone = tone;
  refreshShade();
}

export function watchBackground(): void {
  const bg = document.getElementById('bg1');
  if (!bg) return;
  new MutationObserver(() => { void check(); }).observe(bg, { attributes: true, attributeFilter: ['style'] });
  void check();
}
