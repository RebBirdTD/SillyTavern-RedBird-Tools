/** 没在用的预设：提示词只能看。读的是预设文件里存的那份。 */
import { useMemo, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { Empty } from '../ui/common';
import { ListBar } from '../ui/SidePanel';
import { Chev } from '../wi/Editor';
import { pm, rawGroups, savedPreset } from './bridge';
import { buildUnits, filterUnits, flatten, readGroups, sends, type Filter, type Group, type Item, type OneUnit, type Unit } from './model';
import { Cols, nameOf, placeOf, roleName, SOURCE, special } from './Panel';

/** 预设文件里的提示词，排成列表。文件里没有提示词是 null */
export function savedUnits(name: string): Unit[] | null {
  const saved = savedPreset(name);
  if (!Array.isArray(saved?.prompts)) return null;
  const orders = Array.isArray(saved.prompt_order) ? saved.prompt_order : [];
  const mine = orders.find((x: { character_id?: unknown }) => String(x?.character_id) === String(pm()?.activeCharacter?.id ?? 100001)) ?? orders[0];
  return buildUnits(saved.prompts, mine?.order ?? [], readGroups(rawGroups(saved.extensions)));
}

export function ViewPrompts({ units, phone }: { units: Unit[]; phone: boolean }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const flip = (id: string) => { const x = new Set(open); if (!x.delete(id)) x.add(id); setOpen(x); };
  const all = flatten(units);
  const seq = useMemo(() => new Map(all.filter((i) => !i.loose).map((i, k) => [i.p.identifier, k + 1])), [units]);
  const searching = !!q.trim() || filter !== 'all';
  const hits = filterUnits(units, q, 'all');
  const nAll = flatten(hits).length;
  const nOn = flatten(filterUnits(units, q, 'on')).length;
  const shown = filterUnits(units, q, filter);
  const row = (it: Item, g?: Group) => <ViewRow key={it.p.identifier} it={it} g={g} seq={seq.get(it.p.identifier)} phone={phone} open={open.has(it.p.identifier)} onFold={() => flip(it.p.identifier)} />;
  return (
    <>
      <ListBar cls="rbt-ps-tools" phone={phone} q={q} setQ={setQ} placeholder={t('搜索提示词')}
        filter={filter} onFilter={setFilter} filters={[{ value: 'all', label: `${t('全部')} ${nAll}` }, { value: 'on', label: t('已开启 {n}', { n: nOn }) }, { value: 'off', label: t('已关闭 {n}', { n: nAll - nOn }) }]} />
      <div class="rbt-ps-list view" role="list">
        {!shown.length && <Empty>{t('没有符合的提示词。')}</Empty>}
        {shown.map((u, i) => {
          if (u.kind === 'one') {
            // 没分组的，连着的几条是一块底板
            if (shown[i - 1]?.kind === 'one') return null;
            const end = shown.findIndex((x, k) => k > i && x.kind !== 'one');
            const run = shown.slice(i, end < 0 ? undefined : end) as OneUnit[];
            return <div key={u.item.p.identifier} class="rbt-ps-ones" role="presentation">{!phone && shown.findIndex((x) => x.kind === 'one') === i && <Cols view />}{run.map((x) => row(x.item))}</div>;
          }
          const id = `g:${u.g.id}`; const yes = searching || open.has(id);
          return (
            <div key={id} class="rbt-ps-wrap" role="presentation">
              <div class={`rbt-ps-group ${yes ? 'open' : ''} ${u.g.enabled === false ? 'off' : ''}`} role="listitem">
                <Chev open={yes} disabled={searching} onClick={() => flip(id)} />
                <button type="button" class="rbt-ps-fold" disabled={searching} aria-expanded={yes} onClick={() => flip(id)}>
                  <span class="rbt-ps-gname">{u.g.name || t('（没有名字）')}</span>
                  <span class="rbt-ps-n">{u.items.filter((x) => x.on).length}/{u.items.length}{u.g.enabled === false && ` · ${t('整组已关闭')}`}</span>
                </button>
              </div>
              {yes && u.items.length > 0 && <div class="rbt-ps-inner" role="presentation">{!phone && <Cols view />}{u.items.map((it) => row(it, u.g))}</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}

function ViewRow({ it, g, seq, phone, open, onFold }: { it: Item; g?: Group; seq?: number; phone: boolean; open: boolean; onFold: () => void }) {
  const p = it.p;
  const sub = [phone ? special(p) : '', it.on ? '' : t('已关闭')].filter(Boolean).join(' · ');
  return (
    <div class="rbt-ps-viewitem" role="listitem">
      <div class={`rbt-ps-row ${sends(it, g) ? '' : 'off'}`}>
        <Chev open={open} onClick={onFold} />
        <button type="button" class="rbt-wi-main rbt-ps-main" aria-expanded={open} onClick={onFold}>
          <span class="rbt-ps-seq">{seq}</span>
          <span class="rbt-ps-names"><span class="rbt-wi-name">{nameOf(p)}</span>{sub && <span class="rbt-ps-sub">{sub}</span>}</span>
        </button>
        {!phone && <><span class="rbt-ps-c">{roleName(p.role)}</span><span class="rbt-ps-c">{placeOf(p)}</span></>}
      </div>
      {open && <div class="rbt-ps-cardbody">{p.marker ? <small class="rbt-muted">{SOURCE[p.identifier] ?? t('内容由酒馆自动填写。')}</small> : <pre class="rbt-ps-sent">{p.content || t('（空）')}</pre>}</div>}
    </div>
  );
}
