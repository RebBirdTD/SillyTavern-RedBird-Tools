/**
 * 标题栏里的两种按钮，样子在 titleBtn.css。所有面板、工具箱、窗口都用这两个，不要另写。
 * - ModeBtn：紧跟在标题后面，换「原版界面 / 红鸟版界面」。
 * - TitleAct：靠右、挨着 ✕ 的按钮，比如「设置」「排查信息」。
 * 放它们的两个位置是 .rbt-titlebar-left 和 .rbt-titlebar-right。
 */
import type { JSX, RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { btnClass } from './Btn';

/** 一行放不下（✕ 掉到第二行，或标题被截断）时收起按钮上的字：1 收右边的，2 连切换按钮的也收 */
function fit(bar: HTMLElement): void {
  const title = bar.querySelector<HTMLElement>('.rbt-titlebar-title');
  const text = bar.querySelector<HTMLElement>('.rbt-titlebar-text');
  const x = bar.querySelector<HTMLElement>(':scope > .rbt-titlebar-x');
  if (!title || !text || !x || !bar.offsetWidth) return;
  const crowded = () => x.offsetTop >= title.offsetTop + title.offsetHeight || text.scrollWidth > text.clientWidth + 1;
  delete bar.dataset.fit;
  for (const level of ['1', '2']) {
    if (!crowded()) return;
    bar.dataset.fit = level;
  }
}

const watched = new WeakSet<Element>();
function useFit(ref: RefObject<HTMLElement>): void {
  // 每次画完都量：字会变（换界面、手机上名字短一点）
  useLayoutEffect(() => {
    const bar = ref.current?.closest<HTMLElement>('.rbt-titlebar');
    if (!bar) return;
    fit(bar);
    if (watched.has(bar)) return;
    watched.add(bar);
    // 标题的宽度也看：换聊天时会多出或少掉头像，字体也可能晚一点才加载好。放到下一帧量，避免浏览器报 ResizeObserver 循环
    let frame = 0;
    const watch = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => fit(bar)); });
    watch.observe(bar);
    const text = bar.querySelector('.rbt-titlebar-text');
    if (text) watch.observe(text);
  });
}

export function ModeBtn({ red, title, onClick }: { /** 现在显示的是红鸟版 */ red: boolean; title: string; onClick: (e: JSX.TargetedMouseEvent<HTMLButtonElement>) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useFit(ref);
  const label = red ? t('原版界面@@按钮') : t('红鸟版界面');
  return (
    <button ref={ref} type="button" class={btnClass({ small: true, kind: red ? 'quiet' : 'primary', class: 'rbt-modebtn' })} title={title} aria-label={label} onClick={onClick}>
      <i class="fa-solid fa-right-left" aria-hidden="true" /><span>{label}</span>
    </button>
  );
}

export function TitleAct({ icon, label, title = label, onClick }: { icon: string; label: string; /** 完整的名字（手机上 label 会短一点） */ title?: string; onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useFit(ref);
  return (
    <button ref={ref} type="button" class={btnClass({ kind: 'soft', class: 'rbt-title-act' })} title={title} aria-label={title} aria-haspopup="dialog" onClick={onClick}>
      <i class={`fa-solid ${icon}`} aria-hidden="true" /><span>{label}</span>
    </button>
  );
}
