/**
 * 正则的读和写：全局的、正在用的预设带的、正在聊的卡带的。都走酒馆自己的正则引擎，
 * 和酒馆「正则」面板改的是同一份。界面在 RegexPanel.tsx。
 */
import { signal } from '@preact/signals';
import { putBack } from '../core/regexList';
import { applyBlocks, groupOn, moveInto, rxBlocks, stepBlocks, type RxGroup } from '../core/regexGroups';
import type { Block } from '../core/rows';
import { allowPlace, currentApi, currentPreset, isPlaceAllowed, moveScripts, newRegexId as newId, readGroups, readRegex, regexJob, storedPreset, updateGrouped, updateRegex, type Moved, type RegexPlace } from '../st/regexStore';
import { ctx, currentCharacter, reloadChatSafe, toast, type Any } from '../st/st';
import { archiveVersion, leftText } from '../tools/cards/cards';
import { refreshEnv } from '../tools/env/env';
import { globalValue, setGlobalMany } from '../tools/env/setup';
import { t } from '../i18n/i18n';

export type RxScope = 'global' | 'preset' | 'card';
export const RX_SCOPES: RxScope[] = ['global', 'preset', 'card'];
/** 用在哪些文字上（regex_placement） */
export const PLACE = { user: 1, ai: 2, slash: 3, world: 5, thinking: 6 } as const;

export const rxTick = signal(0);

/** 这一组现在是谁的：哪张卡、哪个预设。要在点下去的时候取，等着写进去时换了卡也不会写到别人那里。没有是 null。 */
export function placeOf(scope: RxScope): RegexPlace | null {
  if (scope === 'global') return { kind: 'global' };
  if (scope === 'card') { const key = String(currentCharacter()?.avatar ?? ''); return key ? { kind: 'card', key } : null; }
  const key = currentPreset();
  const api = currentApi();
  return key && storedPreset(api, key) ? { kind: 'preset', key, api } : null;
}
export const scriptsOf = (scope: RxScope): Any[] => { const at = placeOf(scope); return (at && readRegex(at)) || []; };
export const findScript = (scope: RxScope, id: string): Any | undefined => scriptsOf(scope).find((s) => String(s.id) === id);
/** 用来比较是不是还是同一张卡、同一个预设 */
export const ownerOf = (scope: RxScope): string => JSON.stringify(placeOf(scope));
export function ownerName(scope: RxScope): string {
  return String((scope === 'card' ? currentCharacter()?.name : scope === 'preset' ? currentPreset() : '') ?? '');
}
/** 能不能往这一组里加：要有正在聊的卡 / 正在用的预设 */
export const hasOwner = (scope: RxScope): boolean => !!placeOf(scope);

export const isAllowed = (scope: RxScope): boolean => { const at = placeOf(scope); return !!at && isPlaceAllowed(at); };
export function setAllowed(scope: RxScope, on: boolean): void {
  const at = placeOf(scope);
  if (!at) return;
  allowPlace(at, on);
  changed();
}

// ------------------------------------------------- 聊天要重画 ---
// 正则改了，聊天要重新载入才看得到。面板开着时聊天被挡住，等面板关了再载入一次，
// 免得每拨一个开关就载入一次（长聊天在手机上要好几秒）。

let covered: () => boolean = () => false;
let dirty = '';
let timer: ReturnType<typeof setTimeout> | undefined;
export function setCovered(f: () => boolean): void { covered = f; }
/** 面板关了：有改动就重画聊天；中途换了聊天的，新聊天打开时已经是新的 */
export function flushChat(): void {
  if (!dirty) return;
  const id = dirty;
  dirty = '';
  if (ctx().getCurrentChatId?.() === id) void reloadChatSafe();
}
function chatChanged(): void {
  dirty = String(ctx().getCurrentChatId?.() ?? '');
  clearTimeout(timer);
  if (dirty) timer = setTimeout(() => { if (!covered()) flushChat(); }, 600);
}

function changed(): void {
  rxTick.value++;
  archiveVersion.value++;
  refreshEnv();
  chatChanged();
}

/** 让酒馆自己的正则列表按现在的数据重画（换回原版界面时用）。它没有公开的方法，用它挂在「换聊天」上的那个。 */
export function redrawStRegex(): void {
  // 那个函数顺便会问「要不要启用这张卡的正则」（每张卡只问一次）。重画时不要突然弹一个窗口：先当成问过了，画完改回去，
  // 进卡时该问的由酒馆自己问
  const key = `AlertRegex_${currentCharacter()?.avatar}`;
  const mem = ctx().accountStorage;
  const asked = mem?.getItem?.(key);
  if (!asked) mem?.setItem?.(key, 'true');
  const list: Any[] = ctx().eventSource?.events?.[ctx().eventTypes?.CHAT_CHANGED] ?? [];
  try { void list.find((f) => f?.name === 'checkCharEmbeddedRegexScripts')?.(); } catch { /* 酒馆换了写法：换聊天时它会自己重画 */ }
  if (!asked) mem?.removeItem?.(key);
}

// ------------------------------------------------------------- 写 ---

const failed = (e: unknown): void => { console.error('[RedBird] regex save failed', e); toast('error', t('没能保存正则。请再试一次。（{error}）', { error: (e as Error).message })); };
/** 做一件写正则的事，做完重画；没存上就告诉玩家，返回 false */
async function save(job: Promise<boolean>): Promise<boolean> {
  try { return await job; } catch (e) { failed(e); return false; } finally { changed(); }
}
const update = (at: RegexPlace | null, change: (list: Any[]) => Any[]): Promise<boolean> => (at ? save(updateRegex(at, change)) : Promise.resolve(false));

/** 改一条的内容。patch 要看现在的值才知道改成什么的（加减「用在哪」），写成函数，轮到它写时再算。at 是打开这一条时它在哪（那张卡、那个预设），中途换了卡也写回原来那张。 */
export const patchScript = (at: RegexPlace | null, id: string, patch: Any | ((s: Any) => Any)): Promise<boolean> => update(at, (list) => list.map((s) => (String(s.id) === id ? { ...s, ...(typeof patch === 'function' ? patch(s) : patch) } : s)));

export const isOn = (scope: RxScope, s: Any): boolean => (scope === 'global' ? !!globalValue(`r:${s.id}`) : !s.disabled);

export async function setOn(scope: RxScope, ids: string[], on: boolean, at = placeOf(scope)): Promise<void> {
  if (scope === 'global') {
    // 正在聊的卡单独开关了这一条的，按「全局」改，这张卡继续用自己的。聊天等面板关了一起重画
    await setGlobalMany(ids.map((id) => `r:${id}`), on, { reload: false });
    changed();
    return;
  }
  await update(at, (list) => list.map((s) => (ids.includes(String(s.id)) ? { ...s, disabled: !on } : s)));
}

/** 新建一条，返回它的 id（没建成是空的）。往预设、角色卡里加时顺手允许运行（和酒馆一样），不然加了也没用。 */
export async function createScript(scope: RxScope): Promise<string> {
  const at = placeOf(scope);
  const id = newId();
  if (!at || !(await update(at, (list) => [...list, {
    id, scriptName: t('新正则'), findRegex: '', replaceString: '', trimStrings: [], placement: [PLACE.ai],
    disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null,
  }]))) return '';
  if (!isPlaceAllowed(at)) { allowPlace(at, true); changed(); }
  return id;
}

export async function copyScript(scope: RxScope, id: string): Promise<string> {
  const nid = newId();
  let made = false;
  // 复制的放在原来那条后面，也在同一个组里
  const ok = await grouped(placeOf(scope), (list, groups) => ({
    list: list.flatMap((s) => {
      if (String(s.id) !== id) return [s];
      made = true;
      return [s, { ...structuredClone(s), id: nid, scriptName: t('{name} 副本', { name: s.scriptName }) }];
    }),
    groups: groups.map((g) => (g.items.includes(id) ? { ...g, items: [...g.items, nid] } : g)),
  }));
  return ok && made ? nid : '';
}

// ------------------------------------------------------------- 分组 ---

const grouped = (at: RegexPlace | null, change: (list: Any[], groups: RxGroup[]) => { list: Any[]; groups: RxGroup[] }): Promise<boolean> => (at ? save(updateGrouped(at, change)) : Promise.resolve(false));
export const groupsOf = (at: RegexPlace | null): RxGroup[] => (at ? readGroups(at) : []);
export const blocksOf = (at: RegexPlace | null): Block[] => (at ? rxBlocks((readRegex(at) ?? []).map((s) => String(s.id)), readGroups(at)) : []);
const orderOf = (blocks: Block[]): string => blocks.flatMap((b) => b.ids).join('\n');

/** 拖动、上下方向键。move 轮到写的时候才按那时的列表算：存得慢时接着拖，前一次的不会被盖掉 */
export const saveBlocks = (at: RegexPlace | null, move: (blocks: Block[]) => Block[] | null): Promise<boolean> => grouped(at, (list, groups) => {
  const next = move(rxBlocks(list.map((s) => String(s.id)), groups));
  return next ? applyBlocks(list, groups, next) : { list, groups };
});

/** 放进一个组以后，运行的先后会不会变：组里的排在一起 */
export function moveReorders(at: RegexPlace | null, ids: string[], to: string | null): boolean {
  if (!at) return false;
  // 新建的组（还没有编号）和空组一样算
  const groups = to === '' ? [...readGroups(at), { id: '', name: '', items: [] }] : readGroups(at);
  const order = (readRegex(at) ?? []).map((s) => String(s.id));
  return orderOf(moveInto(rxBlocks(order, groups), ids, to)) !== order.join('\n');
}
export const moveToGroup = (at: RegexPlace | null, ids: string[], to: string | null): Promise<boolean> => grouped(at, (list, groups) => applyBlocks(list, groups, moveInto(rxBlocks(list.map((s) => String(s.id)), groups), ids, to)));

/** 新建一个组，顺便把选中的放进去。返回它的编号，没建成是空的 */
export async function createGroup(at: RegexPlace | null, name: string, ids: string[] = []): Promise<string> {
  const id = newId();
  const ok = await grouped(at, (list, was) => {
    const groups = [...was, { id, name, items: [] }];
    return ids.length ? applyBlocks(list, groups, moveInto(rxBlocks(list.map((s) => String(s.id)), groups), ids, id)) : { list, groups };
  });
  return ok ? id : '';
}
export const renameGroup = (at: RegexPlace | null, id: string, name: string): Promise<boolean> => grouped(at, (list, groups) => ({ list, groups: groups.map((g) => (g.id === id ? { ...g, name } : g)) }));
export const dissolveGroup = (at: RegexPlace | null, id: string): Promise<boolean> => grouped(at, (list, groups) => ({ list, groups: groups.filter((g) => g.id !== id) }));

/**
 * 整组开关。酒馆只认每条正则自己的开关，所以停用就是把里面开着的都停用，另外记住是哪几条，启用时只开它们。
 * 组是开是关不另外记，看里面有没有开着的：在酒馆原版界面里改了，这里也对得上。
 */
export async function setGroupOn(scope: RxScope, id: string, on: boolean, at = placeOf(scope)): Promise<void> {
  const apply = (g: RxGroup, live: string[], isLive: (id: string) => boolean) => {
    const mine = live.filter((x) => g.items.includes(x));
    return on ? { ids: groupOn(g, mine), was: undefined } : { ids: mine.filter(isLive), was: mine.filter(isLive) };
  };
  const mark = (groups: RxGroup[], was?: string[]) => groups.map((g) => { if (g.id !== id) return g; const { was: _, ...rest } = g; return was ? { ...rest, was } : rest; });
  if (scope === 'global') {
    // 全局的开关要过 setGlobalMany（正在聊的卡可能单独设了这一条）
    const g = groupsOf(at).find((x) => x.id === id);
    if (!g) return;
    const r = apply(g, scriptsOf(scope).map((s) => String(s.id)), (x) => !!globalValue(`r:${x}`));
    if (await grouped(at, (list, groups) => ({ list, groups: mark(groups, r.was) }))) await setOn(scope, r.ids, on, at);
    return;
  }
  await grouped(at, (list, groups) => {
    const g = groups.find((x) => x.id === id);
    if (!g) return { list, groups };
    const r = apply(g, list.map((s) => String(s.id)), (x) => !list.find((s) => String(s.id) === x)?.disabled);
    return { list: list.map((s) => (r.ids.includes(String(s.id)) ? { ...s, disabled: !on } : s)), groups: mark(groups, r.was) };
  });
}

/** 往前、往后一位能不能挪：组里的只在组里挪 */
export const canStep = (scope: RxScope, id: string, by: -1 | 1): boolean => !!stepBlocks(blocksOf(placeOf(scope)), id, by);
export const reorder = (scope: RxScope, id: string, by: -1 | 1): Promise<boolean> => grouped(placeOf(scope), (list, groups) => {
  const next = stepBlocks(rxBlocks(list.map((s) => String(s.id)), groups), id, by);
  return next ? applyBlocks(list, groups, next) : { list, groups };
});

/** 删掉预设 / 角色卡里的（全局的走 trash：有备份）。弹一条通知，点一下放回去；放回原来那张卡、那个预设，不管现在在哪。 */
export async function removeScripts(at: RegexPlace | null, ids: string[]): Promise<void> {
  let gone: { s: Any; index: number }[] = [];
  const ok = await update(at, (list) => {
    gone = list.map((s, index) => ({ s, index })).filter((x) => ids.includes(String(x.s.id)));
    return list.filter((s) => !ids.includes(String(s.id)));
  });
  if (!ok || !gone.length) return;
  let undone = false;
  toast('success', t('已删除 {n} 条正则。点这里撤销。', { n: gone.length }), undefined, {
    timeOut: 15000,
    onclick: () => { if (!undone) { undone = true; void update(at, (list) => putBack(list, gone, newId)); } },
  });
}

/** 把预设 / 角色卡里的移到全局 */
export async function moveToGlobal(at: RegexPlace | null, ids: string[]): Promise<boolean> {
  if (!at || at.kind === 'global') return false;
  let r: Moved | null = null;
  const ok = await save(regexJob(async (io) => { r = await moveScripts(io, at, { kind: 'global' }, ids); return !!r; }));
  if (r) movedToGlobal(r);
  return ok;
}
export function movedToGlobal({ gone, left }: Moved): void {
  const n = gone.length;
  if (left) toast('warning', leftText(n, left));
  else toast('success', t('已把 {n} 条正则移到全局。', { n }));
}
