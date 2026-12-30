/** 分组列表里拖动排序：预设面板的「管理」和「自定义菜单」窗口用。落点怎么算进顺序见 core/rows.ts */
import { scrollBox } from './SidePanel';

/** 拖一行：一条线标出会放到哪；靠近上下边时自动滚。松手才改顺序，按 Esc 或被系统打断就不动 */
export function dragRow(e: PointerEvent, from: number, box: HTMLElement, total: number, done: (from: number, at: number, out: boolean) => void): void {
  if (e.button) return;
  e.preventDefault();
  const grip = e.currentTarget as HTMLElement;
  const el = grip.closest<HTMLElement>('[data-row]')!;
  const scroller = scrollBox(box)!;
  const whole = el.classList.contains('group');
  const line = document.createElement('div');
  line.className = 'rbt-ps-dropline';
  el.classList.add('dragging');
  grip.setPointerCapture(e.pointerId);
  let y = e.clientY, at = from, raf = 0;
  let out = !el.classList.contains('inner'); // 放在展开的组的末尾时：在底板里面 = 进组，在底板下面 = 组外面
  const place = () => {
    // 拖一整组：只能放在组和组之间，不放进别的组里
    const rows = [...box.querySelectorAll<HTMLElement>(whole ? '[data-row]:not(.inner)' : '[data-row]')];
    const next = rows.find((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
    const drawn = box.querySelectorAll<HTMLElement>('[data-row]');
    at = next ? Number(next.dataset.row) : Math.min(total, Number(drawn[drawn.length - 1]?.dataset.row ?? from) + 1);
    const area = box.getBoundingClientRect();
    let top = next ? next.getBoundingClientRect().top - 3 : area.bottom - 2;
    let left = next?.classList.contains('inner') ? next.getBoundingClientRect().left : area.left;
    out = false;
    const above = box.querySelector<HTMLElement>(`[data-row="${at - 1}"]`), wrap = above?.closest('.rbt-ps-wrap');
    if (!whole && wrap && !next?.classList.contains('inner')) {
      const end = wrap.getBoundingClientRect().bottom;
      out = y > end || !wrap.querySelector('.rbt-ps-pick.group > .rbt-wi-chev[aria-expanded="true"]');
      if (!out) { top = end - 4; left = above!.classList.contains('inner') ? above!.getBoundingClientRect().left : left + 36; }
    }
    line.style.left = `${left - area.left}px`;
    line.style.transform = `translateY(${top - area.top}px)`;
  };
  const tick = () => {
    if (!grip.isConnected) { stop(false); return; } // 拖着的这一行没了（别处删了它）：收不到松手，不能一直滚
    const b = scroller.getBoundingClientRect();
    const top = box.parentElement?.querySelector('.rbt-ps-tools, .rbt-lb')?.getBoundingClientRect().bottom ?? b.top; // 搜索和筛选停在上面，盖住的地方不算
    const d = y < top + 50 ? -10 : y > b.bottom - 110 ? 10 : 0;
    if (d) { scroller.scrollTop += d; place(); }
    raf = requestAnimationFrame(tick);
  };
  // 真的拖动了才算：按一下就松开，什么都不变，也不自动滚
  const move = (x: PointerEvent) => {
    if (!raf) { if (Math.abs(x.clientY - y) < 4) return; box.append(line); raf = requestAnimationFrame(tick); }
    y = x.clientY; place();
  };
  const stop = (ok: boolean) => {
    cancelAnimationFrame(raf);
    grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', cancel); document.removeEventListener('keydown', esc, true);
    line.remove(); el.classList.remove('dragging');
    if (ok && raf) done(from, at, out);
  };
  const up = () => stop(true);
  const cancel = () => stop(false);
  const esc = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); stop(false); } };
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', cancel); document.addEventListener('keydown', esc, true);
}
