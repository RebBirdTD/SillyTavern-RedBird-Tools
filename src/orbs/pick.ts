/** 让玩家在屏幕上点一下悬浮球来指定它。盖一层透明的板子，点到的球不会真的被按下去。 */
import { t } from '../i18n/i18n';
import { findOrbs, nativeIds, orbAt, useBodyFont } from './find';
import { btnClass } from '../ui/Btn';

const EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click', 'contextmenu'];

/** 画面变暗，已经认出的球留亮 */
function dim(orbs: Element[]): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  const holes = orbs.map((e) => {
    const b = e.getBoundingClientRect(), r = Math.min(b.width, b.height) / 2, w = b.width - 2 * r, h = b.height - 2 * r;
    return `M${b.left + r} ${b.top}h${w}a${r} ${r} 0 0 1 ${r} ${r}v${h}a${r} ${r} 0 0 1 ${-r} ${r}h${-w}a${r} ${r} 0 0 1 ${-r} ${-r}v${-h}a${r} ${r} 0 0 1 ${r} ${-r}z`;
  });
  path.setAttribute('d', `M0 0H${innerWidth}V${innerHeight}H0z${holes.join('')}`);
  path.setAttribute('fill-rule', 'evenodd');
  svg.append(path);
  return svg;
}

const SLOW_MS = 8000;
const late = () => new Promise<never>((_, no) => { setTimeout(() => no(new Error('timeout')), SLOW_MS); });

/** 提示放在哪：上、下、中间三处里压到球最少的那处 */
function placeBar(bar: HTMLElement, avoid: Element[]): void {
  const h = bar.offsetHeight, w = bar.offsetWidth, x = (innerWidth - w) / 2;
  const boxes = avoid.map((e) => e.getBoundingClientRect());
  const cost = (y: number) => boxes.reduce((sum, b) => sum + Math.max(0, Math.min(b.right, x + w) - Math.max(b.left, x)) * Math.max(0, Math.min(b.bottom, y + h) - Math.max(b.top, y)), 0);
  const spots = [72, innerHeight - h - 112, (innerHeight - h) / 2, 72 + h + 16, innerHeight - 2 * h - 128];
  bar.style.top = `${spots.reduce((a, b) => (cost(b) < cost(a) ? b : a))}px`;
}

let stop: (() => void) | null = null;
/** 正在点的时候功能被关掉、换成原版界面：马上撤掉遮罩，不再拦点击 */
export const cancelPick = (): void => stop?.();

/** 返回点到的球；取消返回 null。遮罩和提示马上出现，酒馆的名单在后面等 */
export function pickOrb(known: Element[]): Promise<Element | null> {
  return new Promise((done) => {
    const cover = document.createElement('div');
    cover.className = 'rbt-orb-cover rbt-scope';
    useBodyFont(cover);
    const bar = document.createElement('div');
    bar.className = 'rbt-orb-hint';
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-hand-pointer';
    icon.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.setAttribute('role', 'status');
    text.textContent = t('点一下屏幕上的悬浮球');
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = btnClass({ large: true });
    cancel.textContent = t('取消');
    bar.append(icon, text, cancel);
    let shade = dim(known);
    cover.append(shade, bar);
    document.documentElement.append(cover);
    placeBar(bar, known);
    setTimeout(() => cancel.focus({ preventScroll: true }), 50); // 面板关掉时会把焦点还给原来的按钮，等它还完

    let over = false;
    nativeIds().then(() => Promise.all([findOrbs(), findOrbs(true)])).then(([small, all]) => {
      if (over) return;
      const next = dim([...new Set([...known, ...small])].filter((e) => getComputedStyle(e).clipPath === 'none'));
      shade.replaceWith(next); shade = next;
      placeBar(bar, all);
    }, () => { /* 点的时候再试 */ });

    const clear = () => { EVENTS.forEach((x) => window.removeEventListener(x, on, true)); window.removeEventListener('keydown', key, true); cover.remove(); stop = null; };
    stop = () => { over = true; clear(); done(null); };
    const finish = (el: Element | null) => {
      if (over) return;
      over = true;
      cover.style.opacity = '0';
      // 手机上抬起手指后还会补发一次点击：再拦一小会儿
      setTimeout(() => { if (!cover.isConnected) return; clear(); done(el); }, 350);
    };
    /** 没点中：提示变色抖一下，点的地方闪一个叉 */
    const miss = (x: number, y: number, say: string) => {
      text.textContent = say;
      bar.classList.remove('miss');
      void bar.offsetWidth;
      bar.classList.add('miss');
      const mark = document.createElement('i');
      mark.className = 'rbt-orb-miss fa-solid fa-xmark';
      mark.style.left = `${x}px`; mark.style.top = `${y}px`;
      cover.append(mark);
      setTimeout(() => mark.remove(), 900);
    };
    let turn = 0;
    const tap = async (x: number, y: number) => {
      const mine = ++turn;
      const slow = setTimeout(() => { if (mine === turn && !over) text.textContent = t('正在识别，请稍等'); }, 150);
      let ids: Set<string>;
      try { ids = await Promise.race([nativeIds(), late()]); } catch {
        if (mine === turn && !over) miss(x, y, t('没能识别，请再点一次'));
        return;
      } finally { clearTimeout(slow); }
      if (mine !== turn || over) return;
      cover.style.display = 'none';
      const el = orbAt(x, y, ids);
      cover.style.display = '';
      if (el) finish(el);
      else miss(x, y, t('这里没有悬浮球，请再点一次'));
    };
    const on = (e: Event) => {
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.type !== 'pointerup' || over) return;
      const { clientX: x, clientY: y } = e as PointerEvent;
      const c = cancel.getBoundingClientRect();
      if (x >= c.left - 6 && x <= c.right + 6 && y >= c.top - 6 && y <= c.bottom + 6) finish(null);
      else void tap(x, y);
    };
    const key = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (e.key === 'Escape' || ((e.key === 'Enter' || e.key === ' ') && document.activeElement === cancel)) { e.preventDefault(); finish(null); }
    };
    EVENTS.forEach((x) => window.addEventListener(x, on, { capture: true, passive: false }));
    window.addEventListener('keydown', key, true);
  });
}
