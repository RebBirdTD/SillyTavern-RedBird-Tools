import type { ComponentChildren, RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { ctx } from '../st/st';
import { t } from '../i18n/i18n';
import { birdSvg } from './bird';
import { IconBtn, LinkBtn } from './Btn';

/** 一段字大约多少 Token：停止改动半秒后再算（用酒馆的分词器，和酒馆面板里显示的一样）。还没算出来是 null。 */
export function useTokenCount(text: string): number | null {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (!text) return;
    let live = true;
    const t = setTimeout(() => { void Promise.resolve(ctx().getTokenCountAsync?.(text)).then((v) => { if (live && typeof v === 'number') setN(v); }).catch(() => {}); }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [text]);
  // 打字时先显示上一次的数，停下来再更新；空的不用数
  return text ? n : 0;
}

export function fmtTokens(n: number): string {
  const trim = (x: number, d: number) => x.toFixed(d).replace(/\.0+$/, '');
  if (n >= 1_000_000) return `${Number((n / 1_000_000).toFixed(2))}M`;
  if (n >= 100_000) return `${Math.round(n / 1000)}k`;
  if (n >= 10_000) return `${trim(n / 1000, 1)}k`;
  return String(n);
}

/**
 * 长列表分批画：先画 start 个，列表末尾的标记离屏幕不到 800px 时再加 step 个。
 * 卡很多时一次画完很慢（1000 多张卡，手机上每点一下要等一两秒）。
 * scroller 是滚动的那个框。返回 [画多少个, 改成画多少个, 放在列表末尾的标记]。
 */
export function useBatch(scroller: RefObject<HTMLElement>, total: number, step: number, start = step): [number, (n: number) => void, ComponentChildren] {
  const [n, setN] = useState(start);
  // 记的是标记本身：列表换了一类（标记先没有、后来才画出来）时，个数没变也要重新看
  const [end, setEnd] = useState<HTMLDivElement | null>(null);
  // 每加一批重新看一次：加完标记还在屏幕附近（屏幕很高、一批填不满）就接着加
  useEffect(() => {
    if (!end) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setN((v) => v + step); }, { root: scroller.current, rootMargin: '800px 0px' });
    io.observe(end);
    return () => io.disconnect();
  }, [n, total, end]);
  return [n, setN, n < total ? <div ref={setEnd} class="rbt-batch-end" aria-hidden="true" /> : null];
}

/**
 * 小提醒（比如「名字相近，可以放进文件夹」）：💡 + 一句话 + 句子后面一个带下划线的操作，✕（忽略）固定在右上角。
 * 所有小提醒都长这样，不加别的按钮。
 */
export function Tip({ children, action, onDismiss }: { children: ComponentChildren; action: [string, () => void]; onDismiss: () => void }) {
  return (
    <div class="rbt-hint rbt-tip">
      <i class="fa-solid fa-lightbulb rbt-tip-icon" aria-hidden="true" />
      <p class="rbt-tip-text">{children} <LinkBtn onClick={action[1]}>{action[0]}</LinkBtn></p>
      <IconBtn class="rbt-tip-x" icon="fa-xmark" label={t('忽略这条提醒')} onClick={onDismiss} />
    </div>
  );
}

/** 小红鸟（bird.ts） */
export const Bird = ({ class: cls, face }: { class: string; face?: 'home' | 'lost' }) => <span class="rbt-bird-box" dangerouslySetInnerHTML={{ __html: birdSvg(cls, face) }} />;

/** 列表是空的、搜不到、还在读：都用这一个，上面有只灰色小鸟。busy = 还在读，不放小鸟；role 有值（进行中、出错）也不放。note = 详情页里的一段说明，靠左排 */
export function Empty({ children, note, busy, class: cls, role }: { children: ComponentChildren; note?: boolean; busy?: boolean; class?: string; role?: 'status' | 'alert' }) {
  return <div class={`rbt-empty${note ? ' rbt-empty-note' : ''}${cls ? ` ${cls}` : ''}`} role={role}>{!note && !busy && !role && <Bird class="rbt-empty-bird" face="lost" />}{children}</div>;
}

export function Toggle({ checked, onChange, title, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; title?: string; /** 读屏念的名字 */ label?: string; disabled?: boolean }) {
  return (
    <label class={`rbt-switch ${disabled ? 'disabled' : ''}`} title={title}>
      <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange((e.currentTarget as HTMLInputElement).checked)} />
      <span />
    </label>
  );
}

/** 勾选框本身（18px，清楚的边框和勾），放进整行都能点的 <label> 里用。 */
export function CheckMark({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <input type="checkbox" class="rbt-cb" checked={checked} onChange={(e) => onChange((e.currentTarget as HTMLInputElement).checked)} />;
}

/** 选项行：勾选框紧挨着名字（下面一行灰色说明）；整行都能点，悬停整行变亮。 */
export function CheckRow({ label, detail, checked, onChange }: { label: ComponentChildren; detail?: ComponentChildren; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="rbt-check-row">
      <CheckMark checked={checked} onChange={onChange} />
      <span class="rbt-check-text">
        <span>{label}</span>
        {detail && <small>{detail}</small>}
      </span>
    </label>
  );
}

/** 列表管理时每行最前面的圆形勾选框（整行都能点）。所有列表都用它，和底部「全选」的圆圈一样 */
export function PickMark({ checked, disabled, onChange }: { checked: boolean; disabled?: boolean; onChange: () => void }) {
  return <input type="checkbox" class="rbt-pickmark" checked={checked} disabled={disabled} onChange={onChange} />;
}

/**
 * 可点的一行。规则：整行可点、悬停整行变亮；结尾 › = 在工具箱里打开详情，↗ = 去酒馆面板或网页。
 * 不可点的东西不用这个组件，也不用彩色文字。
 */
export function NavRow({ title, tags, sub, img, icon, art, trailing, external, onClick, hint, pick }: {
  title: ComponentChildren;
  /** 名字后面的标签：名字太长时省略名字，标签一直看得到 */
  tags?: ComponentChildren;
  sub?: ComponentChildren;
  img?: string;
  /** 没有头像的行在头像的位置放一个图标（和有头像的行排在一份列表里时对齐） */
  icon?: string;
  /** 名字左边的缩略图（美化），管理时也在 */
  art?: ComponentChildren;
  trailing?: ComponentChildren;
  external?: boolean;
  onClick: () => void;
  hint?: string;
  /** 管理时：左边是勾选框，点整行勾选，不再打开 */
  pick?: { on: boolean; toggle: () => void };
}) {
  const main = (
    <span class="rbt-navrow-main">
      {tags ? <span class="rbt-navrow-head"><span class="rbt-navrow-title">{title}</span>{tags}</span> : <span class="rbt-navrow-title">{title}</span>}
      {sub && <span class="rbt-navrow-sub">{sub}</span>}
    </span>
  );
  if (pick) {
    return (
      <label class={`rbt-navrow ${pick.on ? 'on' : ''}`} title={hint}>
        <PickMark checked={pick.on} onChange={pick.toggle} />
        {art}
        {main}
        {trailing && <span class="rbt-navrow-trail">{trailing}</span>}
      </label>
    );
  }
  return (
    <button type="button" class="rbt-navrow" onClick={onClick} title={hint}>
      {img && <img class="rbt-navrow-img" src={img} alt="" loading="lazy" />}
      {!img && icon && <span class="rbt-navrow-img rbt-navrow-ic"><i class={`fa-solid ${icon}`} /></span>}
      {art}
      {main}
      {trailing && <span class="rbt-navrow-trail">{trailing}</span>}
      <i class={`fa-solid ${external ? 'fa-arrow-up-right-from-square' : 'fa-chevron-right'} rbt-navrow-icon`} />
    </button>
  );
}

/** 工具箱唯一的小标签。`tone`：accent 是蓝色；ok / warn / bad 和 `color` 在前面加一个彩色小圆点。 */
export function Tag({ children, tone, color, title, class: cls }: { children: ComponentChildren; tone?: 'ok' | 'warn' | 'bad' | 'accent' | 'now' | 'global'; color?: string; title?: string; class?: string }) {
  const dot = color || (tone && !['accent', 'now', 'global'].includes(tone));
  return (
    <span class={`rbt-tag ${tone ? `tone-${tone}` : ''} ${dot ? 'dot' : ''} ${cls ?? ''}`} title={title} style={color ? { '--dot': color } : undefined}>
      {children}
    </span>
  );
}

/** 状态标签只有这两个，所有界面都用它：绿色「当前」、金色皇冠「全局」。`big` 用在详情的大标题下面，可以换成更完整的说法 */
export function NowTag({ big, children }: { big?: boolean; children?: ComponentChildren }) {
  return <Tag tone="now" class={big ? 'big' : ''}>{big && <i class="fa-solid fa-check" aria-hidden="true" />}{children ?? t('当前')}</Tag>;
}
export function GlobalTag({ big, children }: { big?: boolean; children?: ComponentChildren }) {
  return <Tag tone="global" class={big ? 'big' : ''}><i class="fa-solid fa-crown" aria-hidden="true" />{children ?? t('全局')}</Tag>;
}

/**
 * 管理（多选）时底部浮着的那一条：首页的角色、全局工具箱的各个库、全局正则，以后的世界书条目，都用这一个。
 * 最左边一个圆形勾选（和每一行的勾选一样）+「全选」：点它全选，全选了再点取消全选；选了一部分时勾里是一条横线。选了几个看「删除 (2)」上的数字。
 * 对选中的操作一直摆着，没选时是灰的，这样一进来就知道能做什么（按字宽，删除放最后、红字，写着删几个：「删除 (2)」），最右边 ✕ 退出管理（和顶上的「退出管理」一样）。
 * 这条占满列表的宽度；条上的按钮按字宽。手机上操作在第二行。
 */
export function ManageBar({ label, count, all, onExit, end, children }: {
  /** 读屏用：这条是对什么的操作 */
  label: string;
  /** 不写就是「全选」；别的状态时换成一句话（「选择要移入…的世界书」） */
  count?: ComponentChildren;
  /** 现在看得到的这些，选了多少：none / some / all */
  all: { state: 'none' | 'some' | 'all'; disabled?: boolean; onClick: () => void };
  /** 右边的 ✕：退出管理 */
  onExit?: () => void;
  /** 右边换成别的按钮时（「取消」「移入 3 个」） */
  end?: ComponentChildren;
  children?: ComponentChildren;
}) {
  const mark = all.state === 'all' ? 'fa-check' : all.state === 'some' ? 'fa-minus' : '';
  return (
    <div class="rbt-mbar" role="toolbar" aria-label={label}>
      <button type="button" class="rbt-mbar-all" disabled={all.disabled} aria-pressed={all.state === 'all' ? true : all.state === 'some' ? 'mixed' : false}
        title={all.state === 'all' ? t('取消全选') : t('全选')} onClick={all.onClick}>
        <span class={`rbt-mbar-check ${all.state}`} aria-hidden="true">{mark && <i class={`fa-solid ${mark}`} />}</span>
        <span class="rbt-mbar-count">{count ?? t('全选')}</span>
      </button>
      {children && <div class="rbt-mbar-acts">{children}</div>}
      {end ? <div class="rbt-mbar-end">{end}</div> : onExit && (
        <IconBtn class="rbt-mbar-exit" icon="fa-xmark" label={t('退出管理')} onClick={onExit} />
      )}
    </div>
  );
}

/** 管理条上的一个操作：图标 + 名字。删除这类用 danger（红字）。点了就做、只弹确认框的不加省略号。 */
export function ManageBtn({ icon, children, danger, primary, disabled, onClick, pressed, chevron }: { icon?: string; children: ComponentChildren; danger?: boolean; primary?: boolean; disabled?: boolean; onClick: () => void; pressed?: boolean; /** 点了弹出一个列表（「移动」）：字后面一个向下的小箭头 */ chevron?: boolean }) {
  return (
    <button type="button" class={`rbt-mbar-btn${danger ? ' danger' : ''}${primary ? ' primary' : ''}`} disabled={disabled} aria-expanded={pressed} onClick={onClick}>
      {icon && <i class={`fa-solid ${icon}`} aria-hidden="true" />}<span>{children}</span>
      {chevron && <i class="fa-solid fa-chevron-down rbt-mbar-chev" aria-hidden="true" />}
    </button>
  );
}

/** 「全选」三种样子：一个都没选 / 选了一部分 / 全选了（只算现在看得到的） */
/**
 * 管理条上的二选一（开启 / 关闭、常驻 / 关键字）：选中的都是同一种时，那一边亮着；点哪边就把选中的都改成哪边。
 */
export function ManageSeg({ label, disabled, options }: { label: string; disabled?: boolean; options: { key: string; text: ComponentChildren; on: boolean; onClick: () => void }[] }) {
  return (
    <div class="rbt-vseg rbt-mbar-seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.key} type="button" class={o.on ? 'on' : ''} aria-pressed={o.on} disabled={disabled} onClick={o.onClick}><span>{o.text}</span></button>)}
    </div>
  );
}

/** 多选：一个个药丸，点一下选上 / 取消。选上的蓝底加 ✓（不只靠颜色） */
export function Pills({ label, options, isOn, onToggle }: { label: string; options: [string, string][]; isOn: (v: string) => boolean; onToggle: (v: string, on: boolean) => void }) {
  return (
    <div class="rbt-wi-pills" role="group" aria-label={label}>
      {options.map(([v, text]) => {
        const on = isOn(v);
        return <button key={v} type="button" class={'rbt-wi-pill' + (on ? ' on' : '')} aria-pressed={on} onClick={() => onToggle(v, !on)}>{on && <i class="fa-solid fa-check" aria-hidden="true" />}{text}</button>;
      })}
    </div>
  );
}

export function pickState(picked: number, total: number): 'none' | 'some' | 'all' {
  return total > 0 && picked >= total ? 'all' : picked > 0 ? 'some' : 'none';
}
