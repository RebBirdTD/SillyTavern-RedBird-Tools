/**
 * 全局工具箱里的删除（单个和批量）：预设、世界书、美化、全局正则。
 *
 * 每次删除前：
 * 1. 把要删的东西整份备份成一个文件，放在 data/<用户>/user/files（备份失败就不删）；
 * 2. 再用酒馆自己的功能删除（和在酒馆面板里删一样，列表、下拉框都会跟着更新）。
 * 删完弹一条通知「已删除 N 个…，点这里撤销」，点一下就用备份恢复。
 *
 * 正在用的预设和美化不能删（界面上也不让选）。
 */
import { t } from '../i18n/i18n';
import { ctx, loaded, reloadChatSafe, setWorldOn, toast, type Any } from '../st/st';
import { loadThemes, stThemes, type StTheme } from '../look/look';
import { archiveVersion } from './cards/cards';
import { refreshEnv } from './env/env';
import { setGlobal, trueGlobalWorlds } from './env/setup';
import { flushBook } from '../wi/bridge';
import { putBack } from '../core/regexList';
import { newRegexId, readRegex, storedPreset, updateGlobalRegex } from '../st/regexStore';
import { restoreSource, sourceOf, takeSource } from './sources';
import type { SourceRecord } from '../core/cards';

export type TrashKind = 'preset' | 'world' | 'theme' | 'regex';

export const TRASH_LABEL: Record<TrashKind, string> = { preset: t('预设'), world: t('世界书'), theme: t('美化'), regex: t('正则') };

interface Removed {
  kind: TrashKind;
  /** 预设 / 世界书 / 美化的名字，正则的 id */
  id: string;
  name: string;
  data: Any;
  /** 世界书：删之前是不是全局开着；正则：原来在列表里的位置 */
  wasGlobal?: boolean;
  /** 世界书：删之前酒馆里是不是开着（可能只是正在聊的卡单独启用的） */
  wasOn?: boolean;
  index?: number;
  /** 世界书：哪些卡附加了它（charLore 里的名字） */
  aux?: string[];
  /** 预设：是哪个 API 的 */
  api?: string;
  /** 工具箱里记的作者、备注、文件夹：跟着一起删、一起恢复 */
  source?: SourceRecord;
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function backup(kind: TrashKind, items: Removed[]): Promise<string> {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
  const file = `rbt-deleted-${kind}-${stamp}.json`;
  const body = JSON.stringify({ rbtDeleted: kind, at: new Date().toISOString(), items: items.map(({ name, data, wasGlobal, index, aux, api, source }) => ({ name, data, wasGlobal, index, aux, api, source })) }, null, 2);
  const res = await fetch('/api/files/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ name: file, data: toBase64(body) }) });
  if (!res.ok) throw new Error(t('错误 {status}', { status: res.status }));
  return file;
}

/** 附加了这本书的卡（charLore 里记的名字） */
function auxOwners(book: string): string[] {
  return (loaded.worldInfo?.world_info?.charLore ?? []).filter((e: Any) => e.extraBooks?.includes(book)).map((e: Any) => e.name);
}
/** 这本书只附加给这些卡 */
function setAuxOwners(book: string, owners: string[]): void {
  const wi = loaded.worldInfo?.world_info;
  if (!wi || (!owners.length && !auxOwners(book).length)) return;
  const lore: Any[] = (wi.charLore ?? []).map((e: Any) => ({ ...e, extraBooks: (e.extraBooks ?? []).filter((b: string) => b !== book) }));
  for (const name of owners) {
    const e = lore.find((x) => x.name === name);
    if (e) e.extraBooks.push(book); else lore.push({ name, extraBooks: [book] });
  }
  wi.charLore = lore.filter((e) => e.extraBooks.length);
  ctx().saveSettingsDebounced?.();
}

const presetManager = (api?: string): Any => ctx().getPresetManager?.(api);
const globalWorlds = (): string[] => (loaded.worldInfo?.selected_world_info ?? []) as string[];

/** 先读出要删的东西（备份和撤销都用它）。读不到的跳过。 */
async function collect(kind: TrashKind, ids: string[]): Promise<Removed[]> {
  const out: Removed[] = [];
  if (kind === 'preset') {
    // 要存着的那份：酒馆的 getPresetSettings 给的是正在用的设置，Chat Completion 的还是空的
    const api = String(presetManager()?.apiId ?? '');
    for (const name of ids) {
      const data = storedPreset(api, name);
      if (data) out.push({ kind, id: name, name, api, data: structuredClone(data) });
    }
  } else if (kind === 'world') {
    for (const name of ids) {
      const data = await loaded.worldInfo?.loadWorldInfo?.(name);
      if (data) out.push({ kind, id: name, name, data: structuredClone(data), wasGlobal: trueGlobalWorlds().includes(name), wasOn: globalWorlds().includes(name), aux: auxOwners(name) });
    }
  } else if (kind === 'theme') {
    for (const name of ids) {
      const t = stThemes.value.find((x: StTheme) => x.name === name);
      if (t) out.push({ kind, id: name, name, data: structuredClone(t) });
    }
  } else {
    readRegex({ kind: 'global' })!.forEach((s, index) => { if (ids.includes(String(s.id))) out.push({ kind, id: String(s.id), name: s.scriptName || t('(未命名正则)'), data: structuredClone(s), index }); });
  }
  if (kind !== 'regex') for (const it of out) it.source = sourceOf(kind, it.id);
  return out;
}

async function remove(items: Removed[]): Promise<Removed[]> {
  const done: Removed[] = [];
  const kind = items[0]?.kind;
  if (kind === 'regex') {
    const ids = new Set(items.map((i) => i.id));
    updateGlobalRegex((list) => list.filter((s) => !ids.has(String(s.id))));
    return items;
  }
  // 刚打的字还没写进文件：先写完，不然删掉以后它又把书存回来
  if (kind === 'world') await flushBook();
  for (const it of items) {
    try {
      if (kind === 'preset') {
        if (await presetManager(it.api)?.deletePreset?.(it.id)) done.push(it);
      } else if (kind === 'world') {
        if (await loaded.worldInfo?.deleteWorldInfo?.(it.id)) {
          done.push(it);
          // 酒馆只在它自己的删除按钮里清「附加世界书」；不清的话，以后建一本同名的会被这些卡加载
          setAuxOwners(it.id, []);
        }
      } else if (kind === 'theme') {
        const res = await fetch('/api/themes/delete', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ name: it.id }) });
        if (res.ok) {
          document.querySelectorAll<HTMLOptionElement>('#themes option').forEach((o) => { if (o.value === it.id) o.remove(); });
          stThemes.value = stThemes.value.filter((x: StTheme) => x.name !== it.id);
          done.push(it);
        }
      }
    } catch (e) {
      console.error('[RedBird] delete failed', it.name, e);
    }
  }
  return done;
}

/** 存回文件，再加进下拉框。不让酒馆自己加：它会顺便换成这个预设 */
async function restorePreset({ api, name: was, data }: Removed): Promise<void> {
  const pm = presetManager(api);
  // 删掉以后又有了同名的：不盖掉它，换个名字恢复
  let name = was;
  for (let n = 2; storedPreset(api ?? '', name); n++) name = `${was} (${n})`;
  await pm.savePreset(name, data, { skipUpdate: true });
  const { presets, preset_names: names } = pm.getPresetList();
  const at = presets.push(data) - 1;
  if (Array.isArray(names)) names[at] = name; else names[name] = at;
  window.jQuery?.(pm.select)?.append?.(new Option(name, Array.isArray(names) ? name : String(at)));
}

async function restore(items: Removed[]): Promise<void> {
  const kind = items[0]?.kind;
  if (kind === 'regex') {
    updateGlobalRegex((list) => putBack(list, items.map((i) => ({ s: i.data, index: i.index ?? list.length })), newRegexId));
    return;
  }
  for (const it of items) {
    if (kind === 'preset') await restorePreset(it);
    else if (kind === 'world') {
      await loaded.worldInfo?.saveWorldInfo?.(it.name, it.data, true);
      await loaded.worldInfo?.updateWorldInfoList?.();
      // 先恢复它是哪张卡的附加世界书：正在聊的卡该不该用它要看这个
      if (it.aux?.length) setAuxOwners(it.name, it.aux);
      if (it.wasGlobal) await setGlobal(`w:${it.name}`, true);
      // 不是全局的、只有正在聊的卡单独启用：照样启用，离卡时会换回
      else if (it.wasOn) await setWorldOn(it.name, true);
    } else if (kind === 'theme') {
      await fetch('/api/themes/save', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(it.data) });
    }
  }
  if (kind === 'theme') await loadThemes();
}

function after(kind: TrashKind): void {
  archiveVersion.value++;
  refreshEnv();
  // 只有正则会改消息的显示；预设、世界书、美化不用重新载入聊天
  if (kind === 'regex') void reloadChatSafe();
}

/**
 * 删除（已经确认过）。返回实际删掉的个数。删完弹一条可以撤销的通知。
 */
export async function trash(kind: TrashKind, ids: string[]): Promise<number> {
  const label = TRASH_LABEL[kind];
  const items = await collect(kind, ids);
  if (!items.length) { toast('error', t('没能删除{label}。请刷新页面再试一次。', { label }), t('删除')); return 0; }
  let file = '';
  try {
    file = await backup(kind, items);
  } catch (e) {
    toast('error', t('没能先备份，所以没有删除。请再试一次。（{msg}）', { msg: (e as Error).message }), t('删除'));
    return 0;
  }
  const done = await remove(items);
  if (kind !== 'regex') for (const it of done) it.source = takeSource(kind, it.id);
  after(kind);
  if (!done.length) { toast('error', t('没能删除{label}。请刷新页面再试一次。', { label }), t('删除')); return 0; }
  const failed = ids.length - done.length;
  const what = done.length === 1 ? t('「{name}」', { name: done[0].name }) : t('{n} 个{label}@@删除', { n: done.length, label });
  let undone = false;
  toast('success', failed ? t('已删除{what}，另有 {failed} 个没删掉。备份在 data/你的用户名/user/files 里。点这里撤销。', { what, failed }) : t('已删除{what}。备份在 data/你的用户名/user/files 里。点这里撤销。', { what }), t('删除'), {
    timeOut: 15000,
    extendedTimeOut: 8000,
    onclick: async () => {
      if (undone) return;
      undone = true;
      await restore(done);
      if (kind !== 'regex') for (const it of done) if (it.source) restoreSource(kind, it.id, it.source);
      after(kind);
      toast('success', t('已恢复{what}。', { what }), t('删除'));
    },
  });
  return done.length;
}
