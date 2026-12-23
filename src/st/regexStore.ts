/**
 * 正则存在三种地方：全局（酒馆设置）、角色卡、预设。工具箱改正则都从这里写：
 * 1. 写角色卡和预设要等服务器，一个一个排队，轮到时才读现在的列表再改，先点的不会盖掉后点的；
 * 2. 每次都写明是哪张卡、哪个 API 的哪个预设，等的时候换了卡、换了预设也不会写错地方；
 * 3. 没存上就把内存里的改回去并报错。搬家时先确认新地方存上了，再从原处拿掉。
 * 写完通知 onRegexWritten：酒馆自己的正则列表记着旧的内容和位置，不重画的话，在那里点一下会写回旧的。
 */
import { ensureIds, type RegexLike } from '../core/regexList';
import { ctx, currentCharacter, loaded, saveSettings, stModule, type Any } from './st';

export type RegexPlace = { kind: 'global' } | { kind: 'card'; key: string } | { kind: 'preset'; key: string; api: string };

const GLOBAL = 0;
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

/** 哪个 API 里有这个预设：先看现在用的，再看别的。都没有是 ''。 */
export function presetHome(name: string): string {
  const has = (api: string): boolean => { try { return !!manager(api)?.getAllPresets?.().includes(name); } catch { return false; } };
  return [currentApi(), 'openai', 'textgenerationwebui', 'novel', 'kobold'].find((api) => api && has(api)) ?? '';
}

/** 现在这个地方的正则。卡还没读完整、卡或预设不在了是 null。 */
export function readRegex(at: RegexPlace): Any[] | null {
  if (at.kind === 'global') return tidy(engine()?.getScriptsByType?.(GLOBAL));
  if (at.kind === 'card') {
    const f = findCard(at.key);
    return f && !f.char.shallow ? tidy(f.char.data?.extensions?.regex_scripts) : null;
  }
  const pm = manager(at.api);
  return pm?.getAllPresets?.().includes(at.key) ? tidy(pm.readPresetExtensionField({ name: at.key, path: 'regex_scripts' })) : null;
}

/** 全局的改在内存里，酒馆过一会儿存。读和写在同一步里做完，不用排队。 */
export function updateGlobalRegex(change: (list: Any[]) => Any[]): void {
  void engine().saveScriptsByType(change(readRegex({ kind: 'global' })!), GLOBAL);
  saveSettings();
  written();
}

/** 马上存酒馆设置，等到真的存上。酒馆存失败时只弹通知、不报错，存上了才会发 SETTINGS_UPDATED。 */
async function settingsSaved(): Promise<void> {
  const save = (await stModule('/script.js'))?.saveSettings;
  const c = ctx();
  const ev = c.eventTypes?.SETTINGS_UPDATED;
  if (typeof save !== 'function' || !ev) throw new Error('saveSettings');
  let ok = false;
  const on = () => { ok = true; };
  c.eventSource.on(ev, on);
  try { await save(); } finally { c.eventSource.removeListener(ev, on); }
  if (!ok) throw new Error('settings/save');
}

/** 酒馆的 writeExtensionField 存失败时不报错，所以这里自己存，看服务器的回答 */
async function writeCard(avatar: string, list: Any[]): Promise<void> {
  const put = (value: Any[] | undefined): void => {
    const f = findCard(avatar);
    if (!f?.char.data) return;
    (f.char.data.extensions ??= {}).regex_scripts = value;
    if (!f.char.json_data) return;
    const j = JSON.parse(f.char.json_data);
    ((j.data ??= {}).extensions ??= {}).regex_scripts = value;
    f.char.json_data = JSON.stringify(j);
    // 正在聊的卡：酒馆存卡时用的是这个隐藏输入框里的
    if (currentCharacter()?.avatar === avatar) { const el = document.querySelector<HTMLInputElement>('#character_json_data'); if (el) el.value = f.char.json_data; }
  };
  const was = findCard(avatar)?.char.data?.extensions?.regex_scripts;
  put(list);
  try {
    const res = await fetch('/api/characters/merge-attributes', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar, data: { extensions: { regex_scripts: list } } }) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (e) { put(was); throw e; }
}

async function writePreset(api: string, name: string, list: Any[]): Promise<void> {
  const pm = manager(api);
  const was = pm.readPresetExtensionField({ name, path: 'regex_scripts' });
  try { await pm.writePresetExtensionField({ name, path: 'regex_scripts', value: list }); } catch (e) {
    const back = (o: Any) => { if (o?.extensions) o.extensions.regex_scripts = was ?? []; };
    back(pm.getCompletionPresetByName?.(name));
    if (pm.getSelectedPresetName?.() === name) back(pm.getPresetList?.().settings);
    throw e;
  }
}

/** 排队里用的读写：读之前先把没读完整的卡读全；写要等真的存上，没存上会报错。 */
export interface RegexIO { read: (at: RegexPlace) => Promise<Any[] | null>; write: (at: RegexPlace, list: Any[]) => Promise<void> }
const io: RegexIO = {
  read: async (at) => {
    if (at.kind === 'card') { const f = findCard(at.key); if (f?.char.shallow) await ctx().unshallowCharacter?.(f.chid); }
    return readRegex(at);
  },
  write: async (at, list) => {
    try {
      if (at.kind === 'card') await writeCard(at.key, list);
      else if (at.kind === 'preset') await writePreset(at.api, at.key, list);
      else { updateGlobalRegex(() => list); await settingsSaved(); }
    } finally { written(); }
  },
};

let turn: Promise<unknown> = Promise.resolve();
/** 排队做一件要写正则的事 */
export function regexJob<T>(job: (io: RegexIO) => Promise<T>): Promise<T> {
  const run = turn.then(() => job(io));
  turn = run.catch(() => {});
  return run;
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
}
