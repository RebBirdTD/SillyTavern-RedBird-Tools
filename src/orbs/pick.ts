/** 让玩家在屏幕上点一下悬浮球来指定它。盖一层透明的板子，点到的球不会真的被按下去。 */
import { t } from '../i18n/i18n';
import { nativeIds, orbAt } from './find';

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

/** 返回点到的球；取消返回 null */
export async function pickOrb(known: Element[]): Promise<Element | null> {
  const ids = await nativeIds();
  return new Promise((done) => {
    const cover = document.createElement('div');
    cover.className = 'rbt-orb-cover rbt-scope';
    const bar = document.createElement('div');
    bar.className = 'rbt-orb-bar';
    const text = document.createElement('span');
    text.setAttribute('role', 'status');
    text.textContent = t('点一下屏幕上的悬浮球');
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'rbt-btn rbt-btn-small';
    cancel.textContent = t('取消');
    bar.append(text, cancel);
    cover.append(dim(known), bar);
    document.documentElement.append(cover);
    cancel.focus({ preventScroll: true });

    let over = false;
    const finish = (el: Element | null) => {
      if (over) return;
      over = true;
      cover.style.opacity = '0';
      // 手机上抬起手指后还会补发一次点击：再拦一小会儿
      setTimeout(() => { EVENTS.forEach((x) => window.removeEventListener(x, on, true)); window.removeEventListener('keydown', key, true); cover.remove(); done(el); }, 350);
    };
    const on = (e: Event) => {
      e.stopImmediatePropagation();
      e.preventDefault();
      if (e.type !== 'pointerup' || over) return;
      const { clientX: x, clientY: y } = e as PointerEvent;
      const c = cancel.getBoundingClientRect();
      if (x >= c.left - 6 && x <= c.right + 6 && y >= c.top - 6 && y <= c.bottom + 6) { finish(null); return; }
      cover.style.display = 'none';
      const el = orbAt(x, y, ids);
      cover.style.display = '';
      if (el) finish(el);
      else text.textContent = t('这里没有悬浮球，请再点一次');
    };
    const key = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (e.key === 'Escape' || ((e.key === 'Enter' || e.key === ' ') && document.activeElement === cancel)) { e.preventDefault(); finish(null); }
    };
    EVENTS.forEach((x) => window.addEventListener(x, on, { capture: true, passive: false }));
    window.addEventListener('keydown', key, true);
  });
}
