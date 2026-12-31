/** 首页搜索的结果：分类、角色以外的各类。角色卡仍然由首页自己画（Home.tsx），这里只管别的 */
import type { RefObject, ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { findIn, hitRange } from '../core/homeSearch';
import { matchSearch } from '../core/text';
import { lookOn, stThemes, themeTick } from '../look/look';
import { psTick } from '../preset/bridge';
import { rxTick } from '../ext/regex';
import { rxSheet } from '../ext/state';
import { archiveVersion } from '../tools/cards/cards';
import { thTick } from '../tools/scripts/th';
import { LinkBtn } from '../ui/Btn';
import { GlobalTag, NavRow, NowTag, useBatch } from '../ui/common';
import { ThemeArt, useThemes } from '../ui/pages/Looks';
import { SideFilter } from '../ui/SidePanel';
import { GLOBAL_TAB_ICONS, sheetOpen } from '../ui/views';
import { charsTick } from './characters';
import { openDrawers } from './drawers';
import { FIND_KINDS, FIND_LABELS, findIndex, type FindKind, type Found } from './homeIndex';
import { firstRecentLoad, recentChats } from './recent';

/** 「全部」里每一类先列几条 */
const FIRST = 3;
const STEP = 60;
export type HomeKind = 'all' | 'cards' | FindKind;
export type Results = Record<FindKind, Found[]>;

/** 搜到的各类。清单在开始搜时整理一次，之后打字只比名字；从工具箱、面板回来时重新整理（可能改过名、删过） */
export function useFound(q: string, on: boolean): Results | null {
  useEffect(() => { if (on) firstRecentLoad(); }, [on]);
  // 上面开着工具箱或面板时先用原来的：在那里打字、拖滑块，每一下都会让下面的依赖变。关上时再整理
  const covered = sheetOpen.value || !!rxSheet.value || openDrawers.value.length > 0;
  const kept = useRef<Results | null>(null);
  const index = useMemo(() => (kept.current = on ? (covered && kept.current) || findIndex() : null), [on, charsTick.value, recentChats.value, archiveVersion.value, rxTick.value, thTick.value, psTick.value, lookOn.value, themeTick.value, sheetOpen.value, rxSheet.value, openDrawers.value]);
  return useMemo(() => index && Object.fromEntries(FIND_KINDS.map((k) => [k, findIn(index[k], q)])) as Results, [index, q]);
}

/** 分类：没搜到东西的那一类不列 */
export function KindFilter({ value, cards, found, phone, onChange }: { value: HomeKind; cards: number; found: Results; phone: boolean; onChange: (k: HomeKind) => void }) {
  const total = FIND_KINDS.reduce((n, k) => n + found[k].length, cards);
  if (!total) return null;
  const options: { value: HomeKind; label: string }[] = [
    { value: 'all', label: `${t('全部')} ${total}` },
    ...(cards ? [{ value: 'cards' as const, label: `${t('角色@@标签')} ${cards}` }] : []),
    ...FIND_KINDS.filter((k) => found[k].length).map((k) => ({ value: k, label: `${FIND_LABELS[k]} ${found[k].length}` })),
  ];
  return <div class={`rbt-scope rbt-hs-kinds rbt-lb${phone ? ' rbt-phone' : ''}`}><div class="rbt-lb-row"><SideFilter value={value} options={options} onChange={onChange} /></div></div>;
}

/** 搜到的字标成蓝色 */
function Hit({ text, q }: { text: string; q: string }) {
  const r = hitRange(text, q);
  return r ? <>{text.slice(0, r[0])}<mark>{text.slice(...r)}</mark>{text.slice(r[1])}</> : <>{text}</>;
}

/** 名字长的第二行（存档的最后一句）里，搜到的字可能在看不见的后半截：从它前面几个字开始显示 */
function near(text: string, q: string): string {
  const at = hitRange(text, q)?.[0] ?? 0;
  return at > 24 ? `…${text.slice(at - 8, at + 200)}` : text;
}

function Row({ kind, x, q }: { kind: FindKind; x: Found; q: string }) {
  const cover = kind === 'looks' && stThemes.value.length > 0;
  const tags = x.now || x.global ? <>{x.now && <NowTag />}{x.global && <GlobalTag />}</> : undefined;
  // 名字和第二行里都没有搜的字（按扩展的英文名、存档的文件名搜到的）：把搜到的那个写出来，不然看不出为什么会列在这里
  const shown = matchSearch(q, x.name, x.save, x.sub);
  const line = [!shown && x.also?.find((s) => matchSearch(q, s)), x.sub].filter(Boolean).join(' · ');
  const sub: ComponentChildren = line && <>{x.subImg && <img class="rbt-hs-face" src={x.subImg} alt="" loading="lazy" />}<Hit text={near(line, q)} q={q} /></>;
  return (
    <NavRow onClick={x.open} tags={tags} sub={sub} hint={x.save ? `${x.name} · ${x.save}` : x.name} img={x.img}
      icon={x.img || cover ? undefined : GLOBAL_TAB_ICONS[kind as Exclude<FindKind, 'chats'>]}
      art={cover ? <ThemeArt name={x.name} th={stThemes.value.find((s) => s.name === x.name)} size="sm" /> : undefined}
      title={<><Hit text={x.name} q={q} />{x.save && <span class="rbt-hs-save"><Hit text={x.save} q={q} /></span>}</>}
      trailing={x.end && <small>{x.end}</small>} />
  );
}

/** 画封面要读美化的内容，而酒馆只能连同全部预设一次读出来（预设多时几十 MB）：点了「美化」这一类才读。没读过时行首用图标 */
function LoadLooks() { useThemes(); return null; }

export function MoreLink({ text, onClick }: { text: string; onClick: () => void }) {
  return <LinkBtn class="rbt-hs-more" onClick={onClick}>{text}</LinkBtn>;
}

export function KindHead({ label, n }: { label: string; n: number }) { return <h2 class="rbt-hs-h">{label} <small>{n}</small></h2>; }

/** 一整类：很多时先画一批，往下滑接着画 */
function Whole({ kind, list, q, box }: { kind: FindKind; list: Found[]; q: string; box: RefObject<HTMLElement> }) {
  const [n, , more] = useBatch(box, list.length, STEP);
  return <><div class="rbt-hs-rows">{list.slice(0, n).map((x) => <Row key={x.key} kind={kind} x={x} q={q} />)}</div>{more}</>;
}

export function FoundRows({ kind, found, q, box, onKind }: { kind: 'all' | FindKind; found: Results; q: string; box: RefObject<HTMLElement>; onKind: (k: FindKind) => void }) {
  const kinds = kind === 'all' ? FIND_KINDS.filter((k) => found[k].length) : [kind];
  return (
    <div class="rbt-scope rbt-hs">
      {kind === 'looks' && <LoadLooks />}
      {kind !== 'all' ? <Whole key={`${kind}:${q}`} kind={kind} list={found[kind]} q={q} box={box} /> : kinds.map((k) => (
        <section key={k}>
          <KindHead label={FIND_LABELS[k]} n={found[k].length} />
          <div class="rbt-hs-rows">{found[k].slice(0, FIRST).map((x) => <Row key={x.key} kind={k} x={x} q={q} />)}</div>
          {found[k].length > FIRST && <MoreLink text={t('显示全部 {n} 条', { n: found[k].length })} onClick={() => onKind(k)} />}
        </section>
      ))}
    </div>
  );
}

/** 「全部」里角色只占前几排：看现在一排放得下几张 */
export function useFewCards(grid: RefObject<HTMLElement>, list: boolean, phone: boolean, on: boolean): number {
  const [cols, setCols] = useState(1);
  useLayoutEffect(() => {
    const el = grid.current;
    if (!on || !el) return;
    const read = () => setCols(getComputedStyle(el).gridTemplateColumns.split(' ').length);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [on, list]);
  return list ? FIRST : cols * (phone ? 2 : 1);
}
