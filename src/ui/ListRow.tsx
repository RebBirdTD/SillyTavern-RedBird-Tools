/**
 * 工具箱里列表的一行，都用这一个：正则、脚本、世界书、「允许运行」。
 * 左边一个小图标（可以没有），中间名字和灰字，右边是这一行的操作（开关、编辑、移除）。
 * 高度、间距、字号、停用时变淡只在 listRow.css 里定。新的列表用它，不要再写一种行。
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { thumbnailUrl } from '../tools/cards/cards';

export type OwnerKind = 'global' | 'preset' | 'card';
const OWNER_ICON: Record<OwnerKind, string> = { global: 'fa-globe', preset: 'fa-sliders', card: 'fa-id-card' };

/** 这一条是谁的：全局是地球，预设是滑杆，角色卡是它的头像。小标题里已经写了来源，读屏不再念 */
export function OwnerIcon({ kind, avatar }: { kind: OwnerKind; /** 角色卡的头像文件名 */ avatar?: string }) {
  if (kind === 'card' && avatar) return <img src={thumbnailUrl(avatar)} alt="" loading="lazy" />;
  return <RowIcon icon={OWNER_ICON[kind]} />;
}
export const RowIcon = ({ icon }: { icon: string }) => <i class={`fa-solid ${icon}`} aria-hidden="true" />;

export function ListRow({ lead, name, sub, clamp, off, nested, onClick, children }: {
  /** 名字左边：OwnerIcon 或 RowIcon */
  lead?: ComponentChildren;
  name: ComponentChildren;
  sub?: ComponentChildren;
  /** 灰字最多两行，写不下时右边多一个箭头，点了展开（脚本作者常把整段说明写进简介） */
  clamp?: boolean;
  /** 停用了、没在运行：图标和字变淡，右边的操作不变 */
  off?: boolean;
  /** 在文件夹里：往里缩一格 */
  nested?: boolean;
  /** 整行能点，去下一页：行尾一个 ›。这时右边不放别的操作 */
  onClick?: () => void;
  children?: ComponentChildren;
}) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const subRef = useRef<HTMLElement>(null);
  // 收起时看有没有被截断。用 ResizeObserver：浏览器排好版才量，不会逐行逼它重排（换到带大美化的卡时会卡）；拉窄窗口后也会再量
  useEffect(() => {
    const el = subRef.current;
    if (!clamp || !el || open) return;
    const ro = new ResizeObserver(() => setLong(el.scrollHeight > el.clientHeight + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, [sub, open, clamp]);
  const cls = `rbt-lrow ${off ? 'off' : ''} ${nested ? 'nested' : ''}`;
  const body = <>
    {lead && <span class="rbt-lrow-lead">{lead}</span>}
    <span class="rbt-lrow-t"><span>{name}</span>{sub && <small ref={subRef} class={clamp && !open ? 'rbt-clamp2' : ''}>{sub}</small>}</span>
  </>;
  if (onClick) return <button type="button" class={cls} onClick={onClick}>{body}<i class="fa-solid fa-chevron-right rbt-lrow-go" aria-hidden="true" /></button>;
  return (
    <div class={cls}>
      {body}
      {clamp && (long || open) && <RowMore open={open} label={open ? t('收起说明') : t('展开说明')} onClick={() => setOpen(!open)} />}
      {children}
    </div>
  );
}

/** 行里的展开箭头 */
export function RowMore({ open, label, onClick }: { open: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" class="rbt-lrow-more" aria-expanded={open} aria-label={label} title={label} onClick={onClick}>
      <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" />
    </button>
  );
}
