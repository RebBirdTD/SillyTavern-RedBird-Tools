/** 「编辑魔法棒菜单」：拖动排序、分组，关掉的放进菜单底部的「更多」。改了马上生效。 */
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { MORE, moreRows, moveWand, ungroupWand, wandRows, wandView, type WandLayout } from '../core/wand';
import { nudgeRow } from '../core/rows';
import { askText, confirmText, settings } from '../st/st';
import { t } from '../i18n/i18n';
import { Toggle } from '../ui/common';
import { dragRow } from '../ui/dragRow';
import { MoreMenu } from '../ui/Menu';
import { Sheet } from '../ui/Sheet';
import { Chev } from '../wi/Editor';
import { resetWand, saveWand, wandEditing, wandEntries, wandLayout, wandSource } from './wand';

export function WandEditorHost() {
  return wandEditing.value ? <WandEditor /> : null;
}

function WandEditor() {
  const entries = useMemo(wandEntries, []);
  const keys = entries.map((e) => e.key);
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const [lay, setLay] = useState(() => wandLayout(entries));
  // 每个条目是哪个扩展加的：要读扩展的代码，读完一个显示一个
  const [from, setFrom] = useState<Record<string, string>>({});
  useEffect(() => {
    let stop = false;
    for (const e of entries) void wandSource(e).then((s) => { if (s && !stop) setFrom((x) => ({ ...x, [e.key]: s })); });
    return () => { stop = true; };
  }, []);
  const [folded, setFolded] = useState<string[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const isOpen = (g: string) => !folded.includes(g);
  const save = (l: WandLayout) => { setLay(l); saveWand(l); };
  const { blocks, more } = wandView(lay, keys);
  const shown = wandRows(blocks, isOpen);
  const rows = [...shown, ...moreRows(more, isOpen(MORE))];

  const drop = (from: number, at: number, out = false) => { const l = moveWand(lay, rows, from, at, isOpen, out); if (l) save(l); };
  const nudge = (i: number, dir: 1 | -1) => {
    const at = nudgeRow(rows[i].kind === 'group' ? shown : rows, i, dir);
    if (at === null) return;
    const { kind, id } = rows[i];
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(`${kind}:${id}`)}"] .rbt-ps-grip`)?.focus());
    drop(i, at);
  };
  const add = async () => {
    const name = await askText(t('新建分组'), '', t('新建'));
    if (name) save({ ...lay, list: [{ g: `g${Date.now().toString(36)}`, name, ids: [] }, ...lay.list] });
  };
  const rename = async (g: string, old: string) => {
    const name = await askText(t('重命名分组'), old, t('确定'));
    if (name) save({ ...lay, list: lay.list.map((b) => (b.g === g ? { ...b, name } : b)) });
  };
  const ungroup = async (g: string, name: string) => {
    if (await confirmText(t('解散分组「{name}」？', { name }), t('里面的条目都会留下，回到菜单里。'), t('解散'))) save(ungroupWand(lay, g));
  };

  const reset = async () => {
    if (await confirmText(t('恢复默认排列？'), t('你排的顺序、分组和开关会清掉，换成默认的：不常用的酒馆自带功能放进「更多」。'), t('恢复默认'))) { resetWand(); setLay(wandLayout(entries)); }
  };

  const grip = (i: number, name: string) => (
    <button type="button" class="rbt-ps-grip" title={t('拖动排序')} aria-label={t('拖动「{name}」排序，或用上下方向键', { name })}
      onPointerDown={(e) => { if (list.current) dragRow(e, i, list.current, rows.length, drop); }}
      onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); nudge(i, e.key === 'ArrowUp' ? -1 : 1); } }}><i class="fa-solid fa-grip-lines" aria-hidden="true" /></button>
  );
  const item = (id: string, i: number, inner = false, on = true) => {
    const e = byKey.get(id)!;
    return (
      <div key={id} class={`rbt-ps-pick rbt-we-row ${inner ? 'inner' : ''} ${on ? '' : 'off'}`} role="listitem" data-row={i} data-key={`item:${id}`}>
        <Toggle checked={on} title={on ? t('放进「更多」') : t('放回菜单')} label={e.name} onChange={(v) => save({ ...lay, off: v ? lay.off.filter((x) => x !== id) : [...lay.off, id] })} />
        <i class={`rbt-we-ic ${e.icon}`} aria-hidden="true" />
        <span class="rbt-we-name">{e.name}{from[id] && <small>{from[id]}</small>}</span>
        {grip(i, e.name)}
      </div>
    );
  };

  // 连着的几个没分组的条目是一块底板；一组一块，标题下面是里面的条目
  const drawn: ComponentChildren[] = [];
  let i = 0;
  for (let k = 0; k < blocks.length;) {
    const b = blocks[k];
    if (b.g === undefined) {
      const ones: ComponentChildren[] = [];
      const first = b.ids[0];
      for (; k < blocks.length && blocks[k].g === undefined; k++) for (const id of blocks[k].ids) ones.push(item(id, i++));
      drawn.push(<div key={`o:${first}`} class="rbt-ps-ones">{ones}</div>);
      continue;
    }
    const g = b.g, name = b.name ?? '', at = i++;
    const ids = isOpen(g) ? b.ids.map((id) => item(id, i++, true)) : [];
    drawn.push(
      <div key={`g:${g}`} class="rbt-ps-wrap">
        <div class="rbt-ps-pick group rbt-we-row" role="listitem" data-row={at} data-key={`group:${g}`}>
          <Chev open={isOpen(g)} onClick={() => setFolded(isOpen(g) ? [...folded, g] : folded.filter((x) => x !== g))} />
          <span class="rbt-we-name">{name}<small>{b.ids.length}</small></span>
          <MoreMenu title={name} items={[
            { icon: 'fa-pen', text: t('重命名'), next: true, onClick: () => { void rename(g, name); } },
            { icon: 'fa-object-ungroup', text: t('解散分组'), next: true, onClick: () => { void ungroup(g, name); } },
          ]} />
          {grip(at, name)}
        </div>
        {isOpen(g) && <div class="rbt-ps-inner">{ids.length ? ids : <div class="rbt-we-empty">{t('把条目拖到这里')}</div>}</div>}
      </div>,
    );
    k++;
  }

  return (
    <Sheet title={t('编辑魔法棒菜单')} sub={t('关掉或拖进「更多」的条目，收在菜单底部')} onClose={() => { wandEditing.value = false; }}>
      <div class="rbt-we">
        <div class="rbt-we-bar">{settings().wandMenu && <button type="button" class="rbt-btn rbt-btn-small" onClick={() => { void reset(); }}>{t('恢复默认')}</button>}<button type="button" class="rbt-btn rbt-btn-small" onClick={() => { void add(); }}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建分组')}</button></div>
        <div class="rbt-ps-list" role="list" ref={list}>
          {drawn}
          <div key="more" class="rbt-ps-wrap">
            <div class="rbt-ps-pick group rbt-we-row" role="listitem" data-row={shown.length}>
              <Chev open={isOpen(MORE)} onClick={() => setFolded(isOpen(MORE) ? [...folded, MORE] : folded.filter((x) => x !== MORE))} />
              <span class="rbt-we-name">{t('更多')}<small>{more.length}</small></span>
            </div>
            {isOpen(MORE) && <div class="rbt-ps-inner">{more.length ? more.map((id, k) => item(id, shown.length + 1 + k, true, false)) : <div class="rbt-we-empty">{t('把条目拖到这里')}</div>}</div>}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
