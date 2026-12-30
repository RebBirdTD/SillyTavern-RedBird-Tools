/** 能分组、能拖动排序的列表：组标题、管理时的一行、「移到分组」。预设的提示词和正则共用，样式在 preset/preset.css */
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { askText, confirmText } from '../st/st';
import { Chev } from '../wi/Editor';
import { ChangedDot } from './CardTitle';
import { ManageBtn, Toggle } from './common';
import { dragRow } from './dragRow';
import { MoreMenu } from './Menu';
import { MenuAct, MenuLine, Popup } from './pages/setupParts';

/** 分组名前面的文件夹：一眼和单条分开 */
export const GroupIcon = ({ open }: { open: boolean }) => <i class={`fa-solid ${open ? 'fa-folder-open' : 'fa-folder'} rbt-ps-gicon`} aria-hidden="true" />;

/** 组标题：开关、文件夹、名字、开着几条 / 共几条，箭头在最右边 */
export function GroupHead({ name, on, total, off, open, sub, changed, onToggle, disabled, title, onFold }: {
  name: string; on: number; total: number; off: boolean; open: boolean; /** 收起时名字后面的小字 */ sub?: ComponentChildren; changed?: boolean;
  /** 不给就没有开关（只能看） */ onToggle?: (on: boolean) => void; disabled?: boolean; title?: string; onFold?: () => void;
}) {
  const head = useRef<HTMLDivElement>(null);
  const fold = () => {
    // 标题停在上面时收起：先滚回这一组的开头，不然收起后它在屏幕外面
    const wrap = head.current?.closest('.rbt-ps-wrap');
    if (open && wrap && wrap.getBoundingClientRect().top < head.current!.getBoundingClientRect().top - 1) wrap.scrollIntoView({ block: 'start' });
    onFold?.();
  };
  return (
    <div ref={head} class={`rbt-ps-group ${open ? 'open' : ''} ${off ? 'off' : ''}`} role="listitem">
      {onToggle && <Toggle checked={!off} disabled={disabled} label={name || t('（没有名字）')} title={title ?? `${name} · ${off ? t('整组已关闭') : t('整组已开启')}`} onChange={onToggle} />}
      <button type="button" class="rbt-ps-fold" disabled={!onFold} aria-expanded={open} onClick={fold}>
        <GroupIcon open={open} />
        <span class="rbt-ps-gname">{name || t('（没有名字）')}</span>
        <span class="rbt-ps-n">{on}/{total}</span>
        <ChangedDot show={!!changed} />
        {sub && <span class="rbt-ps-sub">{sub}</span>}
      </button>
      <Chev open={open} disabled={!onFold} onClick={fold} />
    </div>
  );
}

/** 分组的 ⋯：重命名、解散 */
export function GroupMenu({ name, note, onRename, onDissolve }: { name: string; /** 解散前说明里面的东西会怎样 */ note: string; onRename: (v: string) => void; onDissolve: () => void }) {
  return <MoreMenu title={name} items={[
    { icon: 'fa-pen', text: t('重命名'), next: true, onClick: () => { void askText(t('重命名分组'), name, t('确定')).then((v) => { if (v) onRename(v); }); } },
    { icon: 'fa-object-ungroup', text: t('解散分组'), next: true, onClick: () => { void confirmText(t('解散分组「{name}」？', { name }), note, t('解散')).then((ok) => { if (ok) onDissolve(); }); } },
  ]} />;
}

export interface GroupOpt { id: string; name: string }
export function GroupPop({ groupsList, cur, open, onClose, onPick, onNew, children }: { groupsList: GroupOpt[]; cur?: string; open: boolean; onClose: () => void; onPick: (to: string | null) => void; onNew: () => void; children: ComponentChildren }) {
  return (
    <Popup title={t('移到分组')} open={open} onClose={onClose} cls="rbt-move rbt-ps-movepop"
      options={open ? groupsList.map((x) => ({ key: x.id, title: x.name, selected: x.id === cur, onPick: () => { onClose(); if (x.id !== cur) onPick(x.id); } })) : []}
      bottom={<>{groupsList.length > 0 && <MenuLine />}
        <MenuAct icon="fa-folder-minus" title={t('不放进分组')} onPick={() => { onClose(); onPick(null); }} />
        <MenuAct icon="fa-folder-plus" title={t('新建分组')} next onPick={() => { onClose(); onNew(); }} /></>}>
      {children}
    </Popup>
  );
}
export function GroupPicker({ groupsList, disabled, onPick, onNew }: { groupsList: GroupOpt[]; disabled: boolean; onPick: (to: string | null) => void; onNew: () => void }) {
  const [open, setOpen] = useState(false);
  return <GroupPop groupsList={groupsList} open={open && !disabled} onClose={() => setOpen(false)} onPick={onPick} onNew={onNew}><ManageBtn icon="fa-folder-open" chevron disabled={disabled} pressed={open} onClick={() => setOpen(!open)}>{t('移到分组')}</ManageBtn></GroupPop>;
}

/** 拖动把手：提示词、正则、世界书条目共用。键盘用上下方向键 */
export function DragGrip({ name, onStart, onNudge }: { name: string; onStart: (e: PointerEvent) => void; onNudge: (dir: 1 | -1) => void }) {
  return (
    <button type="button" class="rbt-ps-grip" title={t('拖动排序')} aria-label={t('拖动「{name}」排序，或用上下方向键', { name })} onPointerDown={onStart}
      onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); onNudge(e.key === 'ArrowUp' ? -1 : 1); } }}><i class="fa-solid fa-grip-lines" aria-hidden="true" /></button>
  );
}

/** 管理时的一行：选中、拖动排序。words：开着、关着怎么说（提示词是开启、关闭，正则是启用、停用） */
export function PickLine({ i, id, name, icon, sub, group, inner, off, open, state, onPick, onFold, onDrop, onNudge, total, list, menu, changed, words }: {
  i: number; id: string; name: string; icon?: ComponentChildren; sub: ComponentChildren; group?: boolean; inner?: boolean; off?: boolean; open?: boolean; state: 'none' | 'some' | 'all'; onPick: () => void; onFold?: () => void;
  onDrop?: (from: number, at: number, out?: boolean) => void; onNudge: (i: number, dir: 1 | -1) => void; total: number; list: { current: HTMLDivElement | null }; menu?: ComponentChildren; changed?: boolean; words?: [on: string, off: string];
}) {
  const start = (e: PointerEvent) => { if (onDrop && list.current) dragRow(e, i, list.current, total, onDrop); };
  const [onWord, offWord] = words ?? [t('已开启'), t('已关闭')];
  return (
    <div class={`rbt-ps-pick ${group ? 'group' : ''} ${inner ? 'inner' : ''} ${off ? 'off' : ''} ${state === 'all' && !group ? 'picked' : ''}`} role="listitem" data-row={i} data-key={id}>
      <button type="button" class="rbt-ps-pickmain" aria-pressed={state === 'all' ? true : state === 'some' ? 'mixed' : false} onClick={onPick}>
        <span class={`rbt-mbar-check ${state}`} aria-hidden="true">{state !== 'none' && <i class={`fa-solid ${state === 'all' ? 'fa-check' : 'fa-minus'}`} />}</span>
        <span class="rbt-wi-main"><span class="rbt-wi-title">{group && <GroupIcon open={!!open} />}{icon}<span class="rbt-wi-name">{name}</span>{group && <span class="rbt-ps-n">{sub}</span>}<ChangedDot show={!!changed} /></span>{!group && sub && <span class="rbt-ps-sub">{sub}</span>}</span>
      </button>
      {/* 开关换成了勾选框：开着还是关着写在右边 */}
      {(!group || off) && <span class="rbt-side-st">{off ? offWord : onWord}</span>}
      {menu}
      {group && <Chev open={!!open} disabled={!onFold} onClick={onFold} />}
      {onDrop && <DragGrip name={name} onStart={start} onNudge={(d) => onNudge(i, d)} />}
    </div>
  );
}
