import { useMemo, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { compareParts, compareRows, composeData, mergeWorld, parts, uniqueIds, variableChanges, variableShape, type CardData, type Change, type Part } from '../core/cardParts';
import type { PreparedCard } from '../core/cardUpdate';
import { loaded, stModule } from '../st/st';
import { CheckRow } from './common';

export async function choicesFor(old: CardData, next: PreparedCard) {
  const changes = compareParts(old, next.data);
  const yaml = (await stModule('/lib.js'))?.yaml;
  const parse = yaml && ((s: string) => yaml.parse(s, { maxAliasCount: 0 }));
  const bound = next.world;
  const book = next.data.character_book;
  const incoming = next.diff && loaded.worldInfo?.convertCharacterBook?.(
    structuredClone({ ...book, entries: uniqueIds(book.entries) }));
  const worldRows = incoming && bound?.entries
    ? compareRows(Object.values(bound.entries), Object.values(incoming.entries), true) : [];
  const available = parts.filter((p) => p !== 'image' || /\.png$/i.test(next.item.file.name));
  return {
    old, next, changes, parse, originalVars: variableShape(old, parse), incoming, worldRows, available,
    enabled: new Set(available), keep: new Set<Change>(), worldMode: 'keep' as 'keep' | 'merge' | 'replace',
    useNew: new Set(worldRows.filter((r) => !r.before)),
  };
}

export type Choices = Awaited<ReturnType<typeof choicesFor>>;

export function selectedData(c: Choices) {
  return composeData(c.old, c.next.data, c.changes, c);
}

export function updatesWorld(c: Choices) {
  return !!c.incoming && (c.worldMode === 'replace' || (c.worldMode === 'merge' && c.useNew.size > 0));
}

export function selectedWorld(c: Choices) {
  if (!c.next.world || !updatesWorld(c)) return null;
  const data = c.worldMode === 'replace' ? c.incoming : mergeWorld(c.next.world, c.worldRows, c.useNew);
  return { before: c.next.world, data };
}

function toggle<T>(items: Set<T>, item: T, on: boolean) {
  const next = new Set(items);
  if (on) next.add(item);
  else next.delete(item);
  return next;
}

function RowDiff({ row, apply, onChange, merge }: {
  row: Change; apply: boolean; onChange: (v: boolean) => void; merge: boolean;
}) {
  const [show, setShow] = useState(false);
  const label = !row.before ? t('新增') : !row.after ? t('移除') : t('修改');
  const fields = (data: CardData, other?: CardData) => Object.entries(data)
    .filter(([key, value]) => !other || JSON.stringify(value) !== JSON.stringify(other[key]))
    .map(([key, value]) => key + '\n' + (typeof value === 'string' ? value : JSON.stringify(value, null, 2))).join('\n\n') || '—';
  return <div class="rbt-update-entry">
    <CheckRow label={row.label} detail={merge ? (row.before ? t('勾选后替换本地条目') : t('勾选后加入当前世界书')) : label}
      checked={apply} onChange={onChange} />
    <button type="button" class="rbt-linkbtn" aria-expanded={show} onClick={() => setShow(!show)}>{show ? t('收起') : t('对比')}</button>
    {show && <div class="rbt-update-compare">
      {row.before && <div><b>{t('当前版本')}</b><pre>{fields(row.before, row.after)}</pre></div>}
      {row.after && <div><b>{t('所选版本')}</b><pre>{fields(row.after, row.before)}</pre></div>}
    </div>}
  </div>;
}

function Differences({ rows, selected, set, merge = false }: {
  rows: Change[]; selected: Set<Change>; set: (value: Set<Change>) => void; merge?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const changes = rows.filter((row) => !row.same && (!merge || row.after));
  if (!changes.length) return null;
  return <div class="rbt-update-details">
    <button type="button" class="rbt-linkbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? t('收起') : t('查看差异（{n}）', { n: changes.length })}
    </button>
    {open && <div>
      <small class="rbt-muted">{merge ? t('本地独有的条目始终保留。同名冲突默认保留本地版本。') : t('勾选表示应用这项变化。取消勾选可保留原内容或跳过新增。脚本文件夹整体处理。')}</small>
      {changes.map((row, i) => <RowDiff key={i} row={row} merge={merge} apply={merge ? selected.has(row) : !selected.has(row)}
        onChange={(v) => set(toggle(selected, row, merge ? v : !v))} />)}
    </div>}
  </div>;
}

const labels = (): Record<Part, string> => ({
  image: t('角色立绘'), profile: t('角色名、描述与设定'), greetings: t('开场白与备选开场白'),
  notes: t('作者注释'), regex: t('卡内正则'), scripts: t('酒馆助手脚本'), book: t('内嵌世界书'),
  metadata: t('作者、版本、标签与其他扩展数据'),
});

export function UpdateChoices({ value: c, set, world }: { value: Choices; set: (c: Choices) => void; world: string }) {
  const names = labels();
  const { originalVars, worldMode, next } = c;
  const vars = useMemo(() => variableShape(selectedData(c), c.parse), [c.old, c.next, c.enabled, c.keep]);
  const changes = variableChanges(originalVars, vars);
  const all = c.enabled.size === c.available.length && !c.keep.size;
  const diff = next.diff;
  return <>
    <div class="rbt-update-choices">
      <div class="rbt-update-source"><b>{t('选择要更新的内容')}</b>
        <button class="rbt-linkbtn" type="button" onClick={() => set({ ...c, enabled: new Set(all ? [] : c.available), keep: new Set() })}>
          {all ? t('取消全选') : t('全选')}
        </button>
      </div>
      <small class="rbt-muted">{t('勾选的部分使用所选版本，其余沿用原卡。聊天记录、置顶和工具箱配置保留。')}</small>
      {c.available.map((p) => {
        const rows = p === 'regex' || p === 'scripts' || p === 'book' ? c.changes[p] : null;
        const checked = c.enabled.has(p);
        return <div key={p} class="rbt-update-part">
          <CheckRow label={names[p]} checked={checked} onChange={(on) => set({ ...c, enabled: toggle(c.enabled, p, on) })} />
          {rows && checked && <Differences rows={rows} selected={c.keep} set={(keep) => set({ ...c, keep })} />}
        </div>;
      })}
    </div>
    {diff && c.incoming && <div class="rbt-update-world">
      <b>{t('独立世界书「{name}」', { name: world })}</b>
      <small>{t('当前 {old} 条，所选文件 {next} 条，正文相同 {same} 条。', { old: diff.world, next: diff.card, same: diff.same })}</small>
      {(['keep', 'replace', 'merge'] as const).map((mode) => <label key={mode}>
        <input type="radio" name="rbt-world-update" checked={worldMode === mode} onChange={() => set({ ...c, worldMode: mode })} />
        {mode === 'keep' ? t('保留当前版本') : mode === 'replace' ? t('备份后整本覆盖') : t('备份后合并条目')}
      </label>)}
      {worldMode !== 'keep' && <small>{t('直接使用所选文件中的世界书，独立于上方勾选。其他绑定这本书的角色也会受影响。')}</small>}
      {worldMode === 'merge' && <small>{t('将采用 {n} 条所选条目，其余保留本地版本。', { n: c.useNew.size })}</small>}
      {worldMode === 'merge' && <Differences rows={c.worldRows} merge selected={c.useNew} set={(useNew) => set({ ...c, useNew })} />}
    </div>}
    <div class="rbt-update-vars">
      <b>{t('存档兼容性')}</b>
      {changes.length > 0 && <details><summary role="alert">{t('检测到 {n} 处卡内变量结构变化，查看详情', { n: changes.length })}</summary>
        <pre>{changes.join('\n')}</pre></details>}
      {(vars.unknown || originalVars.unknown) && <small role="alert">{t('部分初始变量无法解析。')}</small>}
      <small>{t('仅对比卡内可识别的初始变量，不运行脚本，也不检查或迁移旧存档。')}</small>
    </div>
  </>;
}
