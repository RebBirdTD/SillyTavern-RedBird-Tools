/**
 * 全局工具箱的快速导入：拖进来或选几个文件，自动认出是预设、世界书、正则还是角色卡，
 * 交给酒馆自己的导入功能（和在酒馆面板里点「导入」完全一样，酒馆的提示和确认都照常出现）。
 * 插件用 Git 链接安装，走酒馆自己的安装流程（会先弹酒馆的第三方插件提醒）。
 */
import { t } from '../i18n/i18n';
import { ctx, loaded, toast, type Any } from '../st/st';
import { refreshEnv } from './env/env';
import type { GlobalTab } from '../ui/views';

import { detectJson, scriptWaitsForTheme, type ImportKind } from '../core/importKind';
import { cardBaseName, cardFromPng, looksLikeCardBook, summarizeCard, worldEntryCount, worldEntryPrints, type CardSummary } from '../core/cardFile';
export type { ImportKind };

export const KIND_LABEL: Record<ImportKind, string> = {
  preset: t('预设'), world: t('世界书'), regex: t('正则'), character: t('角色卡'), theme: t('美化'), script: t('酒馆助手脚本'), unknown: t('认不出的文件'),
};

export const KIND_TAB: Partial<Record<ImportKind, GlobalTab>> = { preset: 'presets', world: 'worlds', regex: 'regex', theme: 'looks', script: 'scripts' };

/** What a file is, from its extension and (for JSON) its shape. */
export async function detectKind(file: File): Promise<ImportKind> {
  const name = file.name.toLowerCase();
  if (/\.(png|charx|byaf|ya?ml)$/.test(name)) return 'character';
  if (name.endsWith('.lorebook')) return 'world';
  if (!/\.(json|settings)$/.test(name)) return 'unknown';
  let j: unknown;
  try { j = JSON.parse(await file.text()); } catch { return 'unknown'; }
  try { return detectJson(j); } catch { return 'unknown'; }
}

function feed(inputId: string, files: File[], event: 'change' | 'input'): boolean {
  const input = document.getElementById(inputId) as HTMLInputElement | null;
  if (!input) return false;
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  input.files = dt.files;
  input.dispatchEvent(new Event(event, { bubbles: true }));
  return true;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Install a plugin from its Git link through ST's own installer. */
export async function installPlugin(url: string, branch = ''): Promise<boolean> {
  const fn = loaded.extensions?.installExtension;
  if (!fn) { toast('error', t('扩展没有安装。这个版本的酒馆不支持从这里装，请在「扩展 › 安装扩展程序」里装。'), t('安装扩展')); return false; }
  const ok = await fn(url.trim(), false, branch);
  return ok !== false;
}

// ------------------------------------------------------ import dialog ---
// 导入前先问一遍：要不要设成现在在用的、有没有作者链接和备注。

export interface ImportItem {
  file: File;
  kind: ImportKind;
  /** What to call it: the card's name, the preset / worldbook name it will get, the theme's name. */
  title: string;
  /** After import: switch to this preset / turn this book on globally / open this card. */
  activate: boolean;
  author: string;
  linkLabel: string;
  url: string;
  notes: string;
  /** Character cards: what is inside (name, built-in book, regex). */
  card?: CardSummary;
  /** Worldbooks: how many entries. */
  entries?: number;
  /** Worldbooks: fingerprints of the entries (to tell the card's own book from an extra one). */
  prints?: string[];
  /** Left out unless the user ticks it back on (e.g. the JSON copy of a PNG card). */
  skip?: boolean;
  /** Why it was left out (when skipped), or a detail for binding it to the card. */
  note?: string;
  /** Left out because it repeats this (a file name or the card name). */
  dupOf?: string;
  /** 美化: its custom CSS. Script: all its code. Used to pair a script with the 美化 it was made for. */
  code?: string;
  /** Script: made for this 美化 in the same batch (it only works while that 美化 is on), so it is on by default. */
  forTheme?: string;
  /** Worldbook: bind to the card imported in the same batch. Preset: make it that card's recommended preset. Theme: that card's 美化. */
  toCard?: boolean;
  /** Character cards: cards already in ST with the same name, most recently chatted first. `label` tells them apart. */
  sameName?: { avatar: string; label: string }[];
  /** Character cards: update this card in ST with the file (ST's own Replace: chats stay). Empty: add a new card. */
  replace?: string;
  /** 没有同名的卡，但有一张名字很像的（比如「某某」和「某某 v2」）：只提示，不自动选。 */
  similar?: string;
  /** 玩家自己选的要更新的卡（名字不一样）。`replace` 是同一张。 */
  target?: CardTarget;
}

/** 要更新的那张旧卡：文件名，和窗口里显示的名字、头像、灰字 */
export interface CardTarget { avatar: string; name: string; thumb: string; label: string }

/** 酒馆里已经有同名的卡：默认更新最近聊过的那张（聊天记录都在它上面）。`existing` 要按最近聊天排好。 */
export function markSameName(items: ImportItem[], existing: { avatar: string; name: string; label: string }[]): ImportItem[] {
  let bases: Map<string, string> | undefined;
  for (const it of items) {
    if (it.kind !== 'character' || !it.card) continue;
    const same = existing.filter((e) => e.name === it.card!.name).map(({ avatar, label }) => ({ avatar, label }));
    if (!same.length) {
      if (!bases) {
        bases = new Map();
        for (const e of existing) { const b = cardBaseName(e.name); if (b && !bases.has(b)) bases.set(b, e.name); }
      }
      it.similar = bases.get(cardBaseName(it.card.name));
      continue;
    }
    it.sameName = same;
    it.replace = same[0].avatar;
  }
  return items;
}

/** 有的手机给不出 JSON、YAML 的文件类型，酒馆更新角色卡时会当成不支持的文件拒收：按后缀补上。 */
const TYPES: Record<string, string> = { png: 'image/png', json: 'application/json', yaml: 'application/x-yaml', yml: 'application/x-yaml' };
const typed = (f: File): File => {
  const type = TYPES[f.name.split('.').pop()!.toLowerCase()];
  return !type || f.type === type ? f : new File([f], f.name, { type, lastModified: f.lastModified });
};

export async function prepareImport(files: File[]): Promise<ImportItem[]> {
  const out: ImportItem[] = [];
  for (const file of files.map(typed)) {
    const it: ImportItem = { file, kind: await detectKind(file), title: baseName(file), activate: false, author: '', linkLabel: '', url: '', notes: '' };
    try {
      if (it.kind === 'character') {
        const png = /.png$/i.test(file.name);
        const data = png ? cardFromPng(new Uint8Array(await file.arrayBuffer())) : /.json$/i.test(file.name) ? JSON.parse(await file.text()) : null;
        // 普通图片（没有角色卡数据）：酒馆一定导入失败，选文件时就说清楚
        if (png && data === null) { it.kind = 'unknown'; it.note = t('这张图片里没有角色卡，会跳过。'); }
        it.card = summarizeCard(data) ?? undefined;
        if (it.card) it.title = it.card.name;
      }
      if (it.kind === 'world') { const j = JSON.parse(await file.text()); it.entries = worldEntryCount(j); it.prints = worldEntryPrints(j); }
      if (it.kind === 'theme') { const j = JSON.parse(await file.text()); it.title = String(j.name ?? it.title); it.code = String(j.custom_css ?? ''); }
      if (it.kind === 'script') {
        const j = JSON.parse(await file.text());
        const list = Array.isArray(j) ? j : [j];
        if (list.length === 1 && typeof list[0]?.name === 'string') it.title = list[0].name.trim() || it.title;
        const n = list.reduce((k: number, x: { scripts?: unknown[] }) => k + (Array.isArray(x?.scripts) ? x.scripts.length : 1), 0);
        if (n > 1) it.entries = n;
        const code = (x: { content?: unknown; scripts?: unknown[] }): string => [typeof x?.content === 'string' ? x.content : '', ...(Array.isArray(x?.scripts) ? x.scripts.map((y) => code(y as never)) : [])].join('\n');
        it.code = list.map(code).join('\n');
      }
      if (it.kind === 'regex') {
        const j = JSON.parse(await file.text());
        const list = Array.isArray(j) ? j : [j];
        if (list.length === 1 && list[0]?.scriptName) it.title = String(list[0].scriptName);
        else if (list.length > 1) it.entries = list.length;
      }
    } catch { /* unreadable: import as-is */ }
    out.push(it);
  }
  pairScripts(out);
  return relate(out);
}

/** 和美化一起来、只在那套美化下起作用的脚本：默认导入后就运行，不然美化只有一半。 */
function pairScripts(items: ImportItem[]): void {
  const themes = items.filter((i) => i.kind === 'theme' && i.code);
  for (const it of items) {
    if (it.kind !== 'script' || !it.code) continue;
    const t = themes.find((x) => scriptWaitsForTheme(it.code!, x.code!));
    if (t) { it.forTheme = t.title; it.activate = true; }
  }
}

/**
 * Files released together: a PNG and a JSON of the same card are one card (keep the PNG, it has
 * the avatar); a worldbook next to a single card is either the book the card already carries
 * (no need to import it) or one to bind to it; a preset next to it can become its recommended preset.
 */
export function relate(items: ImportItem[]): ImportItem[] {
  const byName = new Map<string, ImportItem[]>();
  for (const it of items) if (it.kind === 'character' && it.card) byName.set(it.card.name, [...(byName.get(it.card.name) ?? []), it]);
  for (const [name, group] of byName) {
    if (group.length < 2) continue;
    const keep = group.find((g) => /.png$/i.test(g.file.name)) ?? group[0];
    for (const g of group) if (g !== keep) { g.skip = true; g.dupOf = keep.file.name; g.note = /.png$/i.test(keep.file.name)
      ? t('这和「{file}」是同一张卡（{name}）。导入 PNG 就够了，它带头像。', { file: keep.file.name, name })
      : t('这和「{file}」是同一张卡（{name}），默认只导入那一个。', { file: keep.file.name, name }); }
  }
  const cards = items.filter((i) => i.kind === 'character' && !i.skip);
  if (cards.length !== 1 || !cards[0].card) return items;
  const card = cards[0].card;
  for (const it of items) {
    if (it.kind === 'world') {
      if (looksLikeCardBook(card, baseName(it.file), it.entries ?? 0, it.prints)) {
        it.skip = true;
        it.dupOf = card.name;
        it.note = t('这就是「{name}」自带的那本世界书，导入卡时会一起导入（卡里 {inCard} 条，这个文件 {inFile} 条）。', { name: card.name, inCard: card.bookEntries, inFile: it.entries ?? '?' });
      } else {
        it.toCard = true;
        it.note = card.bookEntries ? t('这张卡已经自带一本世界书，这本会作为附加世界书绑上。') : '';
      }
    }
    if (it.kind === 'preset') it.toCard = true;
    if (it.kind === 'theme') it.toCard = true;
  }
  return items;
}

const baseName = (f: File) => f.name.replace(/\.[^/.]+$/, '');

/** `failed`：酒馆已经说了没导入成功（它自己弹了提示），不用再问。 */
export interface ImportDone { item: ImportItem; name: string | null; failed?: boolean }

/**
 * 交给酒馆导入，同时拿到它发给服务器的那个导入请求的回复（读不懂算 `{ error: true }`）。没发请求返回 undefined。
 * `start` 返回 Promise 就等它做完（酒馆可能先弹窗问玩家，答完才发请求）；不返回的，酒馆要在这一步里马上发出请求。
 * `name`：请求里要有这个名字才算。等玩家回答弹窗时，别的插件也可能在存预设。
 */
async function importReply(url: RegExp, start: () => unknown, name = ''): Promise<unknown> {
  const orig = window.fetch;
  let reply: Promise<unknown> | undefined;
  const watch: typeof fetch = (input, init) => {
    const res = orig(input, init);
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!reply && url.test(href) && (!name || String(init?.body).includes(`"name":${JSON.stringify(name)}`))) reply = res.then((r) => (r.ok ? r.clone().json() : { error: true })).catch(() => ({ error: true }));
    return res;
  };
  window.fetch = watch;
  // 等的时候别的插件又包了一层：留着它的，我们这层只是原样转发
  try { await start(); } finally { if (window.fetch === watch) window.fetch = orig; }
  return reply;
}

/**
 * 做 `start` 的这段时间里，酒馆每导完一张卡就报一次。`got` 做完，酒馆才会接着导下一张。
 * `target`：要更新的那张旧卡，加新卡时是空的；`avatar`：存好的卡，没存下来是 null。
 * `send`：我们包这一层之前的 fetch。`got` 里要发请求就用它，不会和别的插件的排队互相等。
 */
async function cardReplies(got: (file: File, target: string, avatar: string | null, send: typeof fetch) => void | Promise<void>, start: () => unknown): Promise<void> {
  const orig = window.fetch;
  // 做完就清空：别的插件可能一直留着我们这层，不能连带留着整批文件
  let tell: typeof got | null = got;
  const watch: typeof fetch = (input, init) => {
    const res = orig(input, init);
    if (!tell) return res;
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const file = /\/api\/characters\/import(?:[?#]|$)/.test(href) && init?.body instanceof FormData ? init.body.get('avatar') : null;
    if (!(file instanceof File)) return res;
    const target = String((init!.body as FormData).get('preserved_name') ?? '');
    return (async () => {
      let name: unknown;
      try { const r = await res; if (r.ok) name = (await r.clone().json())?.file_name; } catch { /* 酒馆自己会提示 */ }
      await tell?.(file, target, typeof name === 'string' ? `${name}.png` : null, orig);
      return res;
    })();
  };
  window.fetch = watch;
  // 等的时候别的插件又包了一层：留着它的，我们这层只是原样转发
  try { await start(); } finally { tell = null; if (window.fetch === watch) window.fetch = orig; }
}

/** 预设、世界书：等酒馆导完，返回存好的名字。没存下来（玩家取消、文件坏了、保存失败）返回 null，酒馆自己已经提示过。 */
async function savedName(url: RegExp, start: () => unknown, sent?: string): Promise<string | null> {
  const name = (await importReply(url, start, sent) as { name?: unknown } | undefined)?.name;
  return typeof name === 'string' && name ? name : null;
}

/** 把文件交给酒馆的导入框。用 jQuery 的 triggerHandler 触发，才拿得到酒馆的 Promise，知道它什么时候全部做完。 */
function handOver(inputId: string, files: File[], event: 'change' | 'input'): unknown {
  const input = document.getElementById(inputId) as HTMLInputElement;
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  input.files = dt.files;
  return (window as Any).jQuery(input).triggerHandler(event);
}
/** 弹窗答完、保存完、换上新预设才算完。 */
const importPreset = (file: File): unknown => handOver('openai_preset_import_file', [file], 'input');
/** 全部存好、角色列表刷新完、标签的弹窗答完才算完。 */
const importCards = (files: File[]): unknown => handOver('character_import_file', files, 'change');

export interface ImportHooks {
  characterAvatars: () => string[];
  /** 做完 job 后换回现在的预设，API 和模型不变 */
  keepPreset: <T>(job: () => Promise<T>) => Promise<T>;
  setWorldGlobal: (n: string) => Promise<void>;
  openCharacter: (avatar: string) => Promise<void>;
  saveSource: (kind: 'preset' | 'world' | 'theme', name: string, rec: { author: string; links: { label: string; url: string }[]; notes: string }) => void;
  saveCardRecord: (avatar: string, rec: { links: { label: string; url: string }[]; notes: string }) => void;
  /** `extra`: the card already carries a book, so add this one as an extra book. */
  bindWorld: (avatar: string, world: string, extra: boolean) => Promise<void>;
  setCardPreset: (avatar: string, preset: string) => void;
  /** 卡的美化：和这张卡聊天时整个界面换成它 */
  setCardTheme: (avatar: string, theme: string) => void;
  /**
   * 卡里自带世界书时：告诉酒馆打开这张卡时别弹英文的「要不要导入」。
   * 和酒馆一样，世界书在打开这张卡时才导入：由换卡时的自动导入来做（设置里「自动导入卡里自带的世界书」）。
   */
  skipWorldPrompt?: (avatar: string) => void;
  normalizeUrl: (s: string) => string;
  /** Switch ST's UI theme to this one (and turn the toolbox's own look off). */
  useTheme: (name: string) => Promise<void>;
  /** 用文件更新酒馆里已有的卡（酒馆的替换角色卡），一次全交过去。等酒馆把角色列表也刷新完才返回。 */
  replaceCharacters: (list: { file: File; avatar: string }[]) => Promise<void>;
  /** 把这张卡上次打开的聊天、置顶和绑定的世界书写回新的卡文件 */
  keepOwn: (avatar: string, send: typeof fetch, signal: AbortSignal) => Promise<void>;
  /** 让酒馆重新读一遍角色列表 */
  reloadCharacters: () => Promise<void>;
  /** 角色卡导完了几张 */
  onProgress?: (done: number, total: number) => void;
  /** 酒馆助手脚本：放进全局脚本。`run`：导入后马上运行。返回脚本名，没导进去返回 null。 */
  importScript: (data: unknown, run: boolean) => Promise<string | null>;
}

/**
 * Import with ST's own importers, then apply the extra choices. `hooks` keeps this module free of
 * UI / cards imports (they are passed in by the dialog).
 */
export async function runImport(items: ImportItem[], hooks: ImportHooks): Promise<ImportDone[]> {
  const done: ImportDone[] = [];
  items = items.filter((i) => !i.skip);
  const toCardWorlds: string[] = [];
  let toCardPreset = '';
  let toCardTheme = '';
  const linksOf = (it: ImportItem) => { const u = hooks.normalizeUrl(it.url); return u ? [{ label: it.linkLabel.trim() || t('链接'), url: u }] : []; };
  const hasExtra = (it: ImportItem) => !!(it.author.trim() || linksOf(it).length || it.notes.trim());

  for (const it of items.filter((i) => i.kind === 'world')) {
    let name: string | null = null;
    try { name = await savedName(/\/api\/worldinfo\/import(?:[?#]|$)/, () => loaded.worldInfo.importWorldInfo(it.file)); } catch (e) { toast('error', t('没能导入世界书「{file}」。这个文件可能坏了，或者不是酒馆的世界书。（{msg}）', { file: it.file.name, msg: (e as Error).message }), t('导入')); }
    if (name && hasExtra(it)) hooks.saveSource('world', name, { author: it.author.trim(), links: linksOf(it), notes: it.notes.trim() });
    if (name && it.activate) await hooks.setWorldGlobal(name);
    if (name && it.toCard) toCardWorlds.push(name);
    done.push({ item: it, name, failed: !name });
  }
  for (const it of items.filter((i) => i.kind === 'preset')) {
    // 酒馆只把预设导进聊天补全，现在用的是别的 API 时，换回、绑到卡上都会弄错地方
    if (ctx().mainApi !== 'openai') { toast('error', t('预设没有导入。请先在「API 设置」里选「聊天补全」，再导入一次。'), t('导入')); break; }
    const load = async () => {
      const name = await savedName(/\/api\/presets\/save(?:[?#]|$)/, () => importPreset(it.file), baseName(it.file));
      // 酒馆导入后会自己换成新预设，等它换完
      await loaded.openai?.getPresetApplicationPromise?.();
      return name;
    };
    let name: string | null = null;
    try { name = it.activate ? await load() : await hooks.keepPreset(load); } catch { toast('error', t('预设「{name}」没有导入。请再导入一次。', { name: it.title }), t('导入')); }
    if (name && hasExtra(it)) hooks.saveSource('preset', name, { author: it.author.trim(), links: linksOf(it), notes: it.notes.trim() });
    if (name && it.toCard) toCardPreset = name;
    done.push({ item: it, name, failed: !name });
  }
  for (const it of items.filter((i) => i.kind === 'theme')) {
    let name = '';
    try { name = String(JSON.parse(await it.file.text()).name ?? ''); } catch { /* unreadable */ }
    const has = () => !!name && [...document.querySelectorAll<HTMLOptionElement>('#themes option')].some((o) => o.value === name);
    if (has()) { toast('warning', t('美化「{name}」没有导入，因为已经有一个同名的。要更新的话，先在「用户设置 › 界面主题」里删掉旧的。', { name }), t('导入')); done.push({ item: it, name: null }); continue; }
    const pu = ctx().powerUserSettings;
    const before = String(pu?.theme ?? '');
    if (!feed('ui_preset_import_file', [it.file], 'change')) { toast('error', t('美化「{name}」没有导入。请切回原版界面，在「用户设置 › 界面主题」里导入。', { name: name || it.file.name }), t('导入')); break; }
    let t0 = Date.now();
    while (!has() && Date.now() - t0 < 15000) {
      await wait(300);
      // 主题里有 @import 时酒馆会弹窗确认：玩家还在看，不算时间
      if (document.querySelector('dialog.popup[open]')) t0 = Date.now();
    }
    // 酒馆导入主题时只存文件、不套用，却把「现在的主题」记成了新的这个。改回真正套着的那个：
    // 不然选回原来的主题会被当成换主题，把没存进主题的设置盖掉
    if (has() && before && pu && pu.theme === name) {
      pu.theme = before;
      const sel = document.querySelector<HTMLSelectElement>('#themes');
      if (sel) sel.value = before;
      ctx().saveSettingsDebounced();
    }
    if (has() && hasExtra(it)) hooks.saveSource('theme', name, { author: it.author.trim(), links: linksOf(it), notes: it.notes.trim() });
    if (has() && it.activate) await hooks.useTheme(name);
    if (has() && it.toCard) toCardTheme = name;
    done.push({ item: it, name: has() ? name : null });
  }
  for (const it of items.filter((i) => i.kind === 'script')) {
    let name: string | null = null;
    try { name = await hooks.importScript(JSON.parse(await it.file.text()), it.activate); } catch (e) { toast('error', t('没能导入脚本「{file}」。这个文件可能坏了，或者不是酒馆助手的脚本。（{msg}）', { file: it.file.name, msg: (e as Error).message }), t('导入')); }
    done.push({ item: it, name });
  }
  const rx = items.filter((i) => i.kind === 'regex');
  if (rx.length) { feed('import_regex_file', rx.map((i) => i.file), 'change'); for (const it of rx) done.push({ item: it, name: baseName(it.file) }); }
  // 角色卡一次全交给酒馆：它一张张存，最后只刷新一次角色列表。
  // 分开交的话，每张都要重新读一遍所有的卡，几十张大卡会卡死手机。
  let lastCard: string | null = null;
  const cards = items.filter((i) => i.kind === 'character');
  /** 导完的卡：存好的文件名，没存下来是 null */
  const replies = new Map<ImportItem, string | null>();
  let lastReply = Date.now();
  const updates = cards.filter((i) => i.replace);
  /** 更新好了，但聊天、置顶和绑定的世界书没写回去的 */
  const lostOwn: ImportItem[] = [];
  const batch = async (list: ImportItem[], start: () => unknown) => {
    if (!list.length) return;
    const waiting = [...list];
    await cardReplies(async (file, target, avatar, send) => {
      // 更新旧卡：看酒馆说要更新哪张。加新卡：看文件，可能有同名的，大小和修改时间也要对得上
      let at = waiting.findIndex((i) => i.file === file && (i.replace ?? '') === target);
      if (at < 0) at = waiting.findIndex(({ file: f, replace }) => (target ? replace === target : f.name === file.name && f.size === file.size && f.lastModified === file.lastModified));
      if (at < 0) return;
      const [it] = waiting.splice(at, 1);
      // 新卡文件换掉了玩家自己的聊天、置顶和绑定的世界书：先写回去，再让酒馆导下一张、刷新列表，中途断了也不会丢
      // 10 秒没写完就取消，免得以后才写进去，盖掉玩家新选的
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 10000);
      if (avatar && it.replace) try { await hooks.keepOwn(it.replace, send, stop.signal); } catch (e) { lostOwn.push(it); console.warn('[RedBird] could not write back the last chat of', avatar, e); }
      clearTimeout(timer);
      // 要赶在酒馆打开这张卡之前：更新的正好是在聊的卡时，酒馆一换完就重新打开它
      if (avatar && (!it.card || it.card.bookEntries)) hooks.skipWorldPrompt?.(avatar);
      replies.set(it, avatar);
      lastReply = Date.now();
      hooks.onProgress?.(replies.size, cards.length);
    }, start);
  };
  if (cards.length) hooks.onProgress?.(0, cards.length);
  // 更新已有的卡：用酒馆自己的「替换角色卡」，文件名不变，聊天记录还在
  let updateError = '';
  try { await batch(updates, () => hooks.replaceCharacters(updates.map((i) => ({ file: i.file, avatar: i.replace! })))); } catch (e) { updateError = (e as Error).message; }
  const added = cards.filter((i) => !i.replace);
  // 正在回复时酒馆会拒绝导入，它自己会提示；没导进去的在最后一起说
  const avatarOf = (it: ImportItem): string | null => replies.get(it) ?? null;
  const allListed = (list: ImportItem[]) => { const have = new Set(hooks.characterAvatars()); return list.map(avatarOf).every((a) => !a || have.has(a)); };
  // 卡都存好、进了列表就算完：酒馆接着可能一张张问要不要导入标签，不用等玩家答完
  const finished = async (list: ImportItem[], all: unknown) => {
    let over = false;
    // 别的插件也接了这个导入框时，拿到的可能不是酒馆的 Promise：还有卡没导完，就等到 30 秒没有新动静
    const quiet = async () => { while (!over && !list.every((i) => replies.has(i)) && Date.now() - lastReply < 30000) await wait(500); };
    const end = Promise.resolve(all).then(quiet).finally(() => { over = true; });
    const listed = (async () => { while (!over && !(list.every((i) => replies.has(i)) && allListed(list))) await wait(200); })();
    await Promise.race([end, listed]);
  };
  try { await batch(added, () => { lastReply = Date.now(); return finished(added, importCards(added.map((i) => i.file))); }); } catch { /* see above */ }
  // 导到一半被酒馆中止（比如开始生成回复）：它不会再刷新列表，前面存好的卡要自己刷出来
  if (updateError || !allListed(cards)) { try { await hooks.reloadCharacters(); } catch { /* 下面会说哪些没进列表 */ } }
  const have = new Set(hooks.characterAvatars());
  // 中途出错：只说没更新到的那些
  const notUpdated = updateError ? updates.filter((i) => !avatarOf(i)) : [];
  if (notUpdated.length) toast('error', notUpdated.length > 1
    ? t('没能更新「{name}」等 {n} 张卡。请刷新页面再试一次。（{msg}）', { name: notUpdated[0].target?.name ?? notUpdated[0].title, n: notUpdated.length, msg: updateError })
    : t('没能更新「{name}」。请刷新页面再试一次。（{msg}）', { name: notUpdated[0].target?.name ?? notUpdated[0].title, msg: updateError }), t('导入'));
  if (lostOwn.length) toast('warning', t('卡已经更新，但没能保留置顶、上次打开的聊天和绑定的世界书：{names}。聊天记录还在，请从聊天列表里打开。', { names: lostOwn.map((i) => t('「{name}」', { name: i.title })).join(t('、')) }), t('导入'));
  for (const it of cards) {
    if (notUpdated.includes(it)) { done.push({ item: it, name: null, failed: true }); continue; }
    const file = avatarOf(it);
    // 酒馆说没导入成功：它已经提示过了
    if (replies.has(it) && !file) { done.push({ item: it, name: null, failed: true }); continue; }
    const avatar = file && have.has(file) ? file : null;
    if (avatar && (linksOf(it).length || it.notes.trim())) hooks.saveCardRecord(avatar, { links: linksOf(it), notes: it.notes.trim() });
    if (avatar && it.activate) lastCard = avatar;
    // 一起发布的世界书 / 预设：绑到这张卡上
    if (avatar) {
      for (const w of toCardWorlds) await hooks.bindWorld(avatar, w, !!it.card?.bookEntries);
      if (toCardPreset) hooks.setCardPreset(avatar, toCardPreset);
      if (toCardTheme) hooks.setCardTheme(avatar, toCardTheme);
    }
    done.push({ item: it, name: avatar });
  }
  // 不等卡打开：卡一进列表就算导完（和酒馆自己导入一样），导入窗口马上关
  if (lastCard) void hooks.openCharacter(lastCard);
  setTimeout(() => refreshEnv(), 1500);
  return done;
}
