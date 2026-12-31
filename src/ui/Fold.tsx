/**
 * 点了在原地展开 / 收起的标题行，都用这一个。
 * 箭头在最右边：收起时朝下，展开时朝上，所以标题和下面的内容左边对齐。朝右的 › 只表示去下一页、打开别的面板。
 * 箭头左边放当前的值，或者面板按钮（action）。
 * 高度、字号、箭头只在 fold.css 里定，不要再写一种。
 * 类名都带 rbt-：写成 card、row 这种常见的名字，别的扩展给自己的 .card 写的样式会套到这里来（标题飘出卡片）。
 */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';

/** 原地展开的箭头，标题行、列表行、文件夹、菜单分组都用它 */
export const foldIcon = (open: boolean) => (open ? 'fa-chevron-up' : 'fa-chevron-down');

export type FoldLevel =
  | 'card' // 一张卡片的标题，15px 粗
  | 'sub' // 卡片里的小标题，14px 半粗
  | 'row' // 一组设置里的一行，13px
  | 'note'; // 小字说明，12px

export interface FoldHeadProps {
  title: ComponentChildren;
  level?: FoldLevel;
  /** 标题下面的小字，和标题左对齐 */
  sub?: ComponentChildren;
  /** 右边现在的值，写不下时截断 */
  value?: ComponentChildren;
  tone?: 'ok' | 'warn' | 'dim' | 'set';
  /** 标题前面的东西，比如花费明细的色块 */
  lead?: ComponentChildren;
  /** 箭头左边的按钮。不在整行的点击范围里 */
  action?: ComponentChildren;
  /** 没有能展开的内容：不显示箭头，留着位置，按钮和别的卡片对齐 */
  fixed?: boolean;
  class?: string;
}

export function FoldHead({ title, level = 'sub', sub, value, tone, lead, action, fixed, open, onToggle, class: cls }: FoldHeadProps & { open: boolean; onToggle: () => void }) {
  const inner = <>
    {lead}
    <span class="rbt-fh-t">{title}{sub && <small>{sub}</small>}</span>
    {value != null && value !== '' && <span class={`rbt-fh-v ${tone ?? ''}`} title={typeof value === 'string' ? value : undefined}>{value}</span>}
    {!fixed && <i class={`rbt-fh-ar fa-solid ${foldIcon(open)}`} aria-hidden="true" />}
  </>;
  const main = fixed ? <span class="rbt-fh-btn">{inner}</span>
    : <button type="button" class="rbt-fh-btn" aria-expanded={open} onClick={onToggle}>{inner}</button>;
  return (
    <div class={`rbt-fh rbt-fh-${level} ${sub ? 'rbt-fh-two' : ''} ${cls ?? ''}`}>
      {level === 'card' ? <h3 class="rbt-fh-h">{main}</h3> : main}
      {action && <span class="rbt-setup-acts">{action}</span>}
    </div>
  );
}

/** 自己记着开没开的一块。收起时才显示右边的值和下面的小字 */
export function Fold({ defaultOpen = false, box, children, ...head }: FoldHeadProps & { defaultOpen?: boolean; /** 外面那层的 class */ box?: string; children: ComponentChildren }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div class={box}>
      <FoldHead {...head} value={open ? undefined : head.value} sub={open ? undefined : head.sub} open={open} onToggle={() => setOpen(!open)} />
      {open && children}
    </div>
  );
}
