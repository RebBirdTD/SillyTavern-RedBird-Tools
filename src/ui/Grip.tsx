/**
 * 两栏之间能拖的分界线。首页左栏、聊天工具箱、各个面板的列表都用这一个：拖动、按左右键改宽度，双击恢复默认。
 * 宽度只记在这个浏览器里：各人的屏幕不一样大，不跟着设置同步到别的设备。
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';

/** 记在 key 里的宽度，写到 body 的一个 CSS 变量上。没拖过就不写，用样式里的默认宽度 */
export function savedWidth(key: string, cssVar: string, toCss: (w: number) => string): { put: (w: number) => void; reset: () => void } {
  const show = (w: number) => { if (w) document.body.style.setProperty(cssVar, toCss(w)); else document.body.style.removeProperty(cssVar); };
  const save = (w: number) => { try { if (w) localStorage.setItem(key, String(w)); else localStorage.removeItem(key); } catch { /* 存不了就只管这一次 */ } };
  try { show(Number(localStorage.getItem(key)) || 0); } catch { /* 读不到就用默认的 */ }
  return { put: (w) => { show(Math.round(w)); save(Math.round(w)); }, reset: () => { show(0); save(0); } };
}

export function Grip({ label, edge, read, min, max, put, reset, class: cls = '' }: {
  /** 读屏念的名字 */ label: string; /** 线在这一栏的哪一边 */ edge: 'left' | 'right'; /** 这一栏现在多宽 */ read: (grip: HTMLElement) => number;
  min: number; max: () => number; put: (w: number) => void; reset: () => void; class?: string;
}) {
  const [drag, setDrag] = useState(false);
  const from = useRef<{ x: number; w: number } | null>(null);
  const frame = useRef(0);
  const ref = useRef<HTMLDivElement>(null);
  const dir = edge === 'right' ? 1 : -1;
  const fit = (w: number) => Math.min(Math.max(w, min), Math.max(min, max()));
  const now = () => (ref.current ? read(ref.current) : min);
  const end = () => { from.current = null; setDrag(false); document.body.classList.remove('rbt-resizing'); };
  // 拖到一半面板关了：松手的事件收不到，在这里收尾
  useEffect(() => () => { cancelAnimationFrame(frame.current); if (from.current) document.body.classList.remove('rbt-resizing'); }, []);
  // 宽度写在样式里，不会自己重画：第一次画完、按键改了以后，再读一次给读屏软件
  const [, reread] = useState(0);
  useEffect(() => { reread(1); }, []);
  return (
    <div ref={ref} class={`rbt-grip ${drag ? 'drag' : ''} ${cls}`} role="separator" aria-orientation="vertical" tabIndex={0} aria-label={label} title={t('拖动调整宽度，双击恢复默认')}
      aria-valuemin={min} aria-valuemax={Math.round(Math.max(min, max()))} aria-valuenow={Math.round(now())}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, w: now() };
        setDrag(true); document.body.classList.add('rbt-resizing');
      }}
      onPointerMove={(e) => {
        const s = from.current; if (!s) return;
        const w = fit(s.w + dir * (e.clientX - s.x));
        // 一帧只排一次版：长聊天跟着变宽窄，每次都要重新换行
        cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(() => put(w));
      }}
      onLostPointerCapture={end} onDblClick={reset}
      onKeyDown={(e) => { const by = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0; if (by) { e.preventDefault(); e.stopPropagation(); put(fit(now() + dir * by)); reread((n) => n + 1); } }} />
  );
}
