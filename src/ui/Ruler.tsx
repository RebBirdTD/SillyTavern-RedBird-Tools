/**
 * 数值滑条：一整条就是一个控件——刻度画在条里，已经拖过的部分填上颜色，数值和单位写在右端。
 * 拖动时上面冒出当前数值；点右端的数值可以直接输入（填滑条范围以外的值，比如 8000 Token）。
 * 0 可以表示「不限」（none）。stops：按倍数增长的刻度（比如 0、1k、2k、4k…），常用的小数值不会挤在最左边。
 * 松手（或输入完）才提交一次，拖动过程中不改设置。
 */
import { useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';

export interface RulerProps {
  label: string;
  value: number;
  /** 滑条覆盖的范围（常用范围）；输入可以超出，直到 typeMax */
  min: number; max: number;
  typeMax?: number;
  stops?: number[];
  step?: number;
  /** 小数位数（温度写 1.00）；不写就是整数 */
  digits?: number;
  unit?: string;
  /** 0 显示成「不限」 */
  none?: boolean;
  onChange: (v: number) => void;
}

const TICKS = 11;
const round = (n: number, digits = 0): number => Number(n.toFixed(digits));

function toPos(v: number, p: RulerProps): number {
  if (p.stops?.length) {
    const s = p.stops;
    if (v <= s[0]) return 0;
    if (v >= s[s.length - 1]) return 1;
    const i = s.findIndex((x) => x >= v);
    const a = s[i - 1], b = s[i];
    return ((i - 1) + (v - a) / (b - a)) / (s.length - 1);
  }
  return Math.min(1, Math.max(0, (v - p.min) / (p.max - p.min)));
}

function fromPos(x: number, p: RulerProps): number {
  x = Math.min(1, Math.max(0, x));
  if (p.stops?.length) {
    const s = p.stops;
    return s[Math.round(x * (s.length - 1))];
  }
  const step = p.step ?? 1;
  return round(Math.round((p.min + x * (p.max - p.min)) / step) * step, p.digits);
}

/** 右端写数值的地方要多宽：按这一项最长的数算，刻度排在它左边，不会叠在一起 */
function valueWidth(p: RulerProps): number {
  const n = String(Math.trunc(p.typeMax ?? p.max)).length + (p.digits ? p.digits + 1 : 0);
  const unit = p.unit ? 3 + [...p.unit].reduce((w, c) => w + (c > '⺀' ? 11 : 6.5), 0) : 0;
  return Math.max(84, Math.ceil(n * 8.2 + unit) + 28);
}

export function Ruler(p: RulerProps) {
  const right = valueWidth(p);
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [typing, setTyping] = useState(false);
  const v = drag ?? p.value;
  const pos = toPos(v, p);
  const shown = p.none && !v ? t('不限') : p.digits ? v.toFixed(p.digits) : String(v);

  const at = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r) return p.value;
    // 刻度两头各留 12px，右端留出写数值的地方（和 CSS 里的 --right 一致）
    const left = r.left + 12, width = r.width - 12 - right;
    return fromPos((clientX - left) / width, p);
  };
  const commit = (n: number) => {
    const hi = p.typeMax ?? p.max;
    const c = Math.min(hi, Math.max(p.min, round(n, p.digits)));
    if (c !== p.value) p.onChange(c);
  };
  const step = (dir: number) => {
    if (p.stops?.length) {
      const s = p.stops;
      const i = s.findIndex((x) => x >= p.value);
      const cur = i < 0 ? s.length - 1 : i;
      commit(s[Math.min(s.length - 1, Math.max(0, (s[cur] === p.value ? cur : dir > 0 ? cur - 1 : cur) + dir))]);
    } else commit(p.value + dir * (p.step ?? 1));
  };

  return (
    <div class={`rbt-ruler ${drag !== null ? 'drag' : ''} ${typing ? 'typing' : ''}`} ref={track}
      role="slider" tabIndex={0} aria-label={p.label} aria-valuemin={p.min} aria-valuemax={p.typeMax ?? p.max} aria-valuenow={p.value} aria-valuetext={`${shown}${p.unit && !(p.none && !v) ? ` ${p.unit}` : ''}`}
      style={{ '--pos': String(pos), '--right': `${right}px` }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.rbt-ruler-val')) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setDrag(at(e.clientX));
      }}
      onPointerMove={(e) => { if (drag !== null) setDrag(at(e.clientX)); }}
      onPointerUp={() => { if (drag !== null) { commit(drag); setDrag(null); } }}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => {
        if (typing) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); step(1); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); step(-1); }
      }}>
      <span class="rbt-ruler-fill" />
      <span class="rbt-ruler-ticks" aria-hidden="true">{Array.from({ length: TICKS }, (_, i) => <i key={i} class={i === 0 || i === TICKS - 1 ? 'end' : ''} />)}</span>
      <span class="rbt-ruler-thumb" aria-hidden="true" />
      {drag !== null && <span class="rbt-ruler-bubble" aria-hidden="true">{shown}{p.unit && !(p.none && !v) ? ` ${p.unit}` : ''}</span>}
      {typing
        ? <input class="rbt-ruler-val rbt-ruler-input" type="number" inputMode={p.digits ? 'decimal' : 'numeric'} step="any" aria-label={p.label} defaultValue={p.value ? String(p.value) : ''} placeholder={p.none ? t('不限') : '0'}
            ref={(el) => { if (el && document.activeElement !== el) { el.focus(); el.select(); } }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
              if (e.key === 'Escape') { e.stopPropagation(); setTyping(false); }
            }}
            onBlur={(e) => {
              const raw = (e.currentTarget as HTMLInputElement).value.trim();
              setTyping(false);
              const n = raw === '' ? (p.none ? 0 : p.value) : Number(raw);
              if (Number.isFinite(n)) commit(n);
            }} />
        : <button type="button" class={`rbt-ruler-val ${p.none && !v ? 'none' : ''}`} title={t('点这里直接输入')} onClick={() => setTyping(true)}>
            {shown}{p.unit && !(p.none && !v) && <small>{p.unit}</small>}
          </button>}
    </div>
  );
}
