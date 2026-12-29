/**
 * 正则存在三种地方：全局（酒馆设置）、角色卡、预设。工具箱改正则都从这里写：
 * 1. 写角色卡和预设要等服务器，一个一个排队，轮到时才读现在的列表再改，先点的不会盖掉后点的；
 * 2. 每次都写明是哪张卡、哪个 API 的哪个预设，等的时候换了卡、换了预设也不会写错地方；
 * 3. 没存上就把内存里的改回去并报错。搬家都走 moveScripts：确认新地方存上了，再从原处拿掉；说不准的时候宁可两边都留。
 * 内存里一变就通知 onRegexWritten：酒馆自己的正则列表记着旧的内容和位置，不重画的话，在那里点一下会写回旧的。
 */
import { ensureIds, insertUnique, type RegexLike } from '../core/regexList';
import { readRxGroups, settleGroups, type RxGroup } from '../core/regexGroups';
import { ctx, currentCharacter, loaded, saveSettings, settings, stModule, type Any } from './st';

export type RegexPlace = { kind: 'global' } | { kind: 'card'; key: string } | { kind: 'preset'; key: string; api: string };

const GLOBAL = 0;
/** 预设、角色卡的分组存在自己的 extensions 里，跟着文件一起导出 */
const GROUPS = 'redbird_regex_groups';
const engine = (): Any => loaded.regexEngine;
export const newRegexId = (): string => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const tidy = (v: unknown): Any[] => (Array.isArray(v) ? ensureIds(v.filter((x) => x && typeof x === 'object') as RegexLike[], newRegexId) as Any[] : []);

let written: () => void = () => {};
export function onRegexWritten(f: () => void): void { written = f; }

const findCard = (avatar: string): { char: Any; chid: number } | null => {
  const chid = (ctx().characters ?? []).findIndex((c: Any) => c?.avatar === avatar);
  return chid < 0 ? null : { char: ctx().characters[chid], chid };
};
const manager = (api: string): Any => ctx().getPresetManager?.(api);
export const currentApi = (): string => String(engine()?.getCurrentPresetAPI?.() ?? '');
export const currentPreset = (): string => String(engine()?.getCurrentPresetName?.() ?? '');

/** 预设存着的内容。下拉框里有、但没有存成文件的（Kobold 的「GUI 设置」）是 undefined：往里面写，酒馆不报错也不存。 */
export function storedPreset(api: string, name: string): Any | undefined {
  try {
    const { presets, preset_names: names } = manager(api)?.getPresetList?.() ?? {};
    return presets?.[Array.isArray(names) ? names.indexOf(name) : names?.[name]];
  } catch { return undefined; }
}

/** 哪个 API 里有这个预设：先看现在用的，再看别的。都没有是 ''。 */
export const presetHome = (name: string): string => [currentApi(), 'openai', 'textgenerationwebui', 'novel', 'kobold'].find((api) => api && storedPreset(api, name)) ?? '';

/** 现在这个地方的正则。卡还没读完整、卡或预设不在了是 null。 */
export function readRegex(at: RegexPlace): Any[] | null {
  if (at.kind === 'global') return tidy(engine()?.getScriptsByType?.(GLOBAL));
  if (at.kind === 'card') {
    const f = findCard(at.key);
    return f && !f.char.shallow ? tidy(f.char.data?.extensions?.regex_scripts) : null;
  }
  return storedPreset(at.api, at.key) ? tidy(manager(at.api).readPresetExtensionField({ name: at.key, path: 'regex_scripts' })) : null;
}

/** 这个地方的分组 */
export function readGroups(at: RegexPlace): RxGroup[] {
  const raw = at.kind === 'global' ? settings().regexGroups
    : at.kind === 'card' ? findCard(at.key)?.char.data?.extensions?.[GROUPS]
    : storedPreset(at.api, at.key) && manager(at.api).readPresetExtensionField({ name: at.key, path: GROUPS });
  const groups = readRxGroups(raw);
  return groups.length ? settleGroups((readRegex(at) ?? []).map((s) => String(s.id)), groups) : groups;
}

/** 全局的改在内存里，酒馆过一会儿存。读和写在同一步里做完，不用排队。 */
export function updateGlobalRegex(change: (list: Any[]) => Any[]): void {
  void engine().saveScriptsByType(change(readRegex({ kind: 'global' })!), GLOBAL);
  saveSettings();
  written();
}

/** 马上存酒馆设置，再从服务器读回来，看这几条在不在。酒馆存失败时不报错，「存过设置」的事件也可能是别的保存发的，都不能当数。 */
async function globalSaved(must: Any[]): Promise<void> {
  await (await stModule('/script.js')).saveSettings();
  const res = await fetch('/api/settings/get', { method: 'POST', headers: ctx().getRequestHeaders(), body: '{}', signal: AbortSignal.timeout?.(60000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const saved = new Set((JSON.parse((await res.json()).settings).extension_settings?.regex ?? []).map((s: Any) => JSON.stringify(s)));
  if (!must.every((s) => saved.has(JSON.stringify(s)))) throw new Error('settings/save');
}

/** 没存上要改回去时：现在的还是刚写进去的那份才改。等的时候玩家在酒馆原版界面里又改过的，不能抹掉 */
// 要和写之前记下的文字比：酒馆是直接改这个数组的，拿数组自己比永远一样
const untouched = (o: Any, wrote: string): boolean => JSON.stringify(o?.extensions?.regex_scripts) === wrote;

/** 酒馆的 writeExtensionField 存失败时不报错，所以这里自己存，看服务器的回答 */
async function writeCard(avatar: string, list: Any[], groups?: RxGroup[]): Promise<void> {
  type Kept = { regex_scripts?: Any[]; [GROUPS]?: unknown };
  const put = (value: Kept): void => {
    const f = findCard(avatar);
    if (!f?.char.data) return;
    Object.assign(f.char.data.extensions ??= {}, value);
    if (!f.char.json_data) return;
    const j = JSON.parse(f.char.json_data);
    Object.assign((j.data ??= {}).extensions ??= {}, value);
    f.char.json_data = JSON.stringify(j);
    // 正在聊的卡：酒馆存卡时用的是这个隐藏输入框里的
    if (currentCharacter()?.avatar === avatar) { const el = document.querySelector<HTMLInputElement>('#character_json_data'); if (el) el.value = f.char.json_data; }
  };
  const show = (value: Kept): void => { put(value); written(); };
  const ext = findCard(avatar)?.char.data?.extensions;
  const next: Kept = { regex_scripts: list, ...(groups && { [GROUPS]: groups }) };
  const was: Kept = { regex_scripts: ext?.regex_scripts, ...(groups && { [GROUPS]: ext?.[GROUPS] }) };
  const wrote = JSON.stringify(list);
  show(next);
  try {
    const res = await fetch('/api/characters/merge-attributes', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar, data: { extensions: next } }), signal: AbortSignal.timeout?.(60000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (e) { if (untouched(findCard(avatar)?.char.data, wrote)) show(was); throw e; }
}

async function writePreset(api: string, name: string, list: Any[], groups?: RxGroup[]): Promise<void> {
  const pm = manager(api);
  // 存着的和正在用的一起改：酒馆要等存完才改存着的那份，这时重新选一次预设，会把旧的换回来
  if (!storedPreset(api, name)) throw new Error('preset');
  const both: Any[] = [storedPreset(api, name), pm.getSelectedPresetName?.() === name ? pm.getPresetList?.().settings : null].filter(Boolean);
  const was = both.map((o) => ({ regex_scripts: o.extensions?.regex_scripts ?? [], ...(groups && { [GROUPS]: o.extensions?.[GROUPS] ?? [] }) }));
  const put = (o: Any, value: Any): void => { o.extensions = { ...(o.extensions ?? {}), ...value }; };
  const wrote = JSON.stringify(list);
  for (const o of both) put(o, { regex_scripts: list, ...(groups && { [GROUPS]: groups }) });
  written();
  // 分组已经放进去了：酒馆存的是整个预设，存一次就够
  try { await pm.writePresetExtensionField({ name, path: 'regex_scripts', value: list }); } catch (e) {
    // 等的时候换了预设，正在用的那份已经是别的预设的了，不能往里面放
    // 反过来，等的时候换到了这个预设，正在用的那份也是刚才的新内容，一起改回去
    if (untouched(both[0], wrote)) put(both[0], was[0]);
    const live = pm.getSelectedPresetName?.() === name ? pm.getPresetList().settings : null;
    if (live && untouched(live, wrote)) put(live, was[1] ?? was[0]);
    written();
    saveSettings(); // 酒馆先存设置、再存预设文件：设置里可能已经是新的，也要改回去
    throw e;
  }
}

// 正在换预设时，名字已经是新的，内容还是旧预设的：等内容换好再读，不然会把旧预设的正则写进新预设。
// 听「换之前」「换之后」两个事件：酒馆自己的那个 Promise 还要等玩家回答「要不要启用预设里的正则」，太晚了
let switching = 0;
let broken = false; // 换到一半出错了：正在用的内容不知道是哪个预设的，换好下一次之前不写
let applied: Promise<void> = Promise.resolve();
let done: () => void = () => {};
export function watchPresetSwitch(): void {
  const c = ctx(), es = c.eventSource, et = c.eventTypes;
  if (!et?.OAI_PRESET_CHANGED_BEFORE || !et?.OAI_PRESET_CHANGED_AFTER || typeof es?.makeFirst !== 'function') return;
  es.makeFirst(et.OAI_PRESET_CHANGED_BEFORE, () => { if (broken) { broken = false; switching = 0; } if (!switching++) applied = new Promise((r) => { done = r; }); });
  es.makeFirst(et.OAI_PRESET_CHANGED_AFTER, () => { if (switching && !--switching) done(); });
}
async function presetSettled(): Promise<void> {
  if (!switching) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('preset')), 10000); });
  // 酒馆的 Promise 先完成的：没有「换之后」这一步也算换好了；出错的不能写
  const now = (): unknown => loaded.openai?.getPresetApplicationPromise?.() ?? applied, mine = now();
  const over = Promise.resolve(mine).then(() => { if (now() === mine) { switching = 0; done(); } }, () => { if (switching && now() === mine) { broken = true; throw new Error('preset'); } });
  over.catch(() => {});
  try { await Promise.race([applied, over, late]); } finally { clearTimeout(timer); }
}

/** 排队里用的读写：读之前先把没读完整的卡读全；写要等真的存上，没存上会报错。must：写全局时，要确认存上的那几条。 */
export interface RegexIO { read: (at: RegexPlace) => Promise<Any[] | null>; write: (at: RegexPlace, list: Any[], must?: Any[], groups?: RxGroup[]) => Promise<void> }
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const io: RegexIO = {
  read: async (at) => {
    // 酒馆刷新角色列表时，会先把列表清空：等它回来，不能当成卡不在了
    for (let i = 0; at.kind === 'card' && i < 100 && !ctx().characters?.length; i++) await sleep(100);
    if (at.kind === 'card') { const f = findCard(at.key); if (f?.char.shallow) await ctx().unshallowCharacter?.(f.chid); }
    if (at.kind === 'preset' && at.api === 'openai') await presetSettled();
    return readRegex(at);
  },
  write: async (at, list, must = list, groups) => {
    if (at.kind === 'card') await writeCard(at.key, list, groups);
    else if (at.kind === 'preset') await writePreset(at.api, at.key, list, groups);
    else { updateGlobalRegex(() => list); await globalSaved(must); }
  },
};

let turn: Promise<unknown> = Promise.resolve();
/** 排队做一件要写正则的事。整份存预设的（改预设里的模型）也排这里，免得互相盖掉。 */
export function regexJob<T>(job: (io: RegexIO) => Promise<T>): Promise<T> {
  const run = turn.then(() => job(io));
  turn = run.catch(() => {});
  return run;
}

export interface Moved { /** 搬走的，和原来的位置 */ gone: { s: Any; index: number }[]; /** 原来的编号 → 新地方的编号 */ ids: Map<string, string>; /** 新地方有了，原处没删掉：两边都有 */ left?: Error }
/**
 * 把几条从一个地方搬到另一个地方（在 regexJob 里用）。没搬成会报错，原处不动；找不到要搬的、新地方不在了是 null。
 * 存的时候玩家又改了这几条的，用新的内容再存一次，才从原处拿掉。
 */
export async function moveScripts({ read, write }: RegexIO, from: RegexPlace, to: RegexPlace, ids: string[], change: (s: Any) => Any = (s) => s): Promise<Moved | null> {
  // 读不到（卡没读完整、预设不在了）是 null，和「里面没有」不一样
  const pick = async (): Promise<Moved['gone'] | null> => (await read(from))?.map((s, index) => ({ s: structuredClone(s), index })).filter((x) => ids.includes(String(x.s.id))) ?? null;
  let gone = await pick();
  const target = await read(to);
  if (!gone?.length || !target) return null;
  const { ids: now } = insertUnique(target, gone.map((x) => x.s), newRegexId);
  const added = new Set(now.values());
  const others = (list: Any[]): Any[] => list.filter((s) => !added.has(String(s.id)));
  const text = (l: Moved['gone']): string => JSON.stringify(l.map((x) => x.s));
  try {
    for (let done = false; !done;) {
      const put: Any[] = gone.map(({ s }) => ({ ...change(s), id: now.get(String(s.id)) }));
      const cur = await read(to);
      if (!cur) throw new Error(to.kind);
      await write(to, [...others(cur), ...put], put);
      const latest = await pick();
      // 新地方已经存上了，原处现在读不到：什么都不删
      if (!latest) return { gone, ids: now, left: new Error(from.kind) };
      done = text(latest) === text(gone);
      gone = latest;
    }
  } catch (e) {
    if (to.kind === 'global') updateGlobalRegex(others);
    throw e;
  }
  const rest = (list: Any[]): Any[] => list.filter((s) => !now.has(String(s.id)));
  if (from.kind === 'global') updateGlobalRegex(rest);
  // 没删掉也可能是删了、回答没收到：新地方的那份一定要留着
  else try {
    const list = await read(from);
    if (!list) throw new Error(from.kind);
    await write(from, rest(list));
  } catch (e) { return { gone, ids: now, left: e as Error }; }
  return { gone, ids: now };
}

/** 改一个地方的正则。卡或预设不在了返回 false；没存上会报错。 */
export async function updateRegex(at: RegexPlace, change: (list: Any[]) => Any[]): Promise<boolean> {
  if (at.kind === 'global') { updateGlobalRegex(change); return true; }
  return regexJob(async ({ read, write }) => {
    const list = await read(at);
    if (!list) return false;
    await write(at, change(list));
    return true;
  });
}

/** 正则和分组一起改（排先后、整组开关）：一次存进去，不会只存上一半 */
export async function updateGrouped(at: RegexPlace, change: (list: Any[], groups: RxGroup[]) => { list: Any[]; groups: RxGroup[] }): Promise<boolean> {
  if (at.kind === 'global') {
    updateGlobalRegex((list) => { const next = change(list, readGroups(at)); settings().regexGroups = next.groups; return next.list; });
    return true;
  }
  return regexJob(async ({ read, write }) => {
    const list = await read(at);
    if (!list) return false;
    const groups = readGroups(at), next = change(list, groups);
    if (next.list === list && next.groups === groups) return true; // 没有变化，不用存
    await write(at, next.list, undefined, next.groups);
    return true;
  });
}

export function isPlaceAllowed(at: RegexPlace): boolean {
  const es = ctx().extensionSettings ?? {};
  if (at.kind === 'global') return true;
  return at.kind === 'card' ? (es.character_allowed_regex ?? []).includes(at.key) : (es.preset_allowed_regex?.[at.api] ?? []).includes(at.key);
}
export function allowPlace(at: RegexPlace, on: boolean): void {
  const re = engine();
  if (at.kind === 'card') { const c = findCard(at.key)?.char; if (on) re.allowScopedScripts(c); else re.disallowScopedScripts(c); }
  if (at.kind === 'preset') { if (on) re.allowPresetScripts(at.api, at.key); else re.disallowPresetScripts(at.api, at.key); }
  saveSettings();
  written();
}
